//! Reading single Roblox log lines.
//!
//! Lines look like `ISO,elapsed,thread,level[,Severity] [FLog::Channel] message`
//! (Sober's own copy prefixes them with `info: Roblox: `). The helper only
//! decides which lines matter ([`is_relevant`]) and keeps just enough state to
//! tell whether the player is in SCR ([`Session`]) for the tray. Turning
//! announcements into trains and station boards is the website's job
//! (`src/core/realtime/parser.ts`), so the helper never needs updating when
//! that parsing improves.

/// SCR's main place id; any place that prints `[SCR_SETUP]` counts too.
pub const SCR_PLACE_ID: u64 = 696_347_899;

/// The `FLog` channel and the message of a log line.
pub fn split_line(line: &str) -> Option<(&str, &str)> {
    let start = line.find("[FLog::")? + "[FLog::".len();
    let rest = &line[start..];
    let end = rest.find(']')?;
    let channel = &rest[..end];
    let msg = rest[end + 1..].strip_prefix(' ').unwrap_or(&rest[end + 1..]);
    Some((channel, msg))
}

/// Is this a line real-time mode uses? Announcements, joining/leaving a
/// server, the signed-in user and SCR's own start-up line.
pub fn is_relevant(line: &str) -> bool {
    if !line.contains("[FLog::") {
        return false;
    }
    line.contains(" announcement on ")
        || line.contains("! Joining game")
        || line.contains("[SCR_SETUP]")
        || line.contains("SCR Version")
        || line.contains("Disconnect")
        || line.to_ascii_lowercase().contains("placeid:")
}

/// `! Joining game '<job>' place <id> at <ip>` -> the place id.
fn joined_place(msg: &str) -> Option<u64> {
    let at = msg.find("! Joining game '")?;
    let rest = &msg[at..];
    let place = rest.find("' place ")? + "' place ".len();
    let digits: String = rest[place..].chars().take_while(|c| c.is_ascii_digit()).collect();
    digits.parse().ok()
}

/// Whether the player is in a game, and whether that game is SCR, by the log.
/// Mirrors the website's parser closely enough for the tray's status line.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct Session {
    pub in_game: bool,
    pub scr: bool,
}

impl Session {
    pub fn apply(&mut self, line: &str) {
        let Some((channel, msg)) = split_line(line) else {
            return;
        };
        if let Some(place) = joined_place(msg) {
            self.in_game = true;
            self.scr = place == SCR_PLACE_ID;
        } else if msg.starts_with("[SCR_SETUP]")
            || msg.starts_with("SCR Version")
            || msg.starts_with("Playing onboard announcement on ")
            || msg.starts_with("Playing station announcement on ")
        {
            self.in_game = true;
            self.scr = true;
        } else if channel == "Network"
            && (msg.contains("Client:Disconnect")
                || msg.to_ascii_lowercase().contains("disconnection notification"))
        {
            self.in_game = false;
        }
    }

    pub fn in_scr(&self) -> bool {
        self.in_game && self.scr
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ONBOARD: &str = "2026-12-03T21:10:22.520Z,52.0,d13176c0,6,Info [FLog::CreatorOutput] Playing onboard announcement on {718996f4-31cf-4859-88fe-1215607f2549}: ThisIs/Beechley/./TrainFor/Stepford Bay";
    const STATION: &str = "2026-12-03T21:09:38.036Z,52.0,d13176c0,6,Info [FLog::CreatorOutput] Playing station announcement on Beechley: Platform3/ForThe/Number21/Number10/MetroTo/Stepford Bay";
    const JOIN: &str = "2026-12-03T21:08:48.392Z,2.39,d13176c0,6 [FLog::Output] ! Joining game 'c41e2f7a' place 696347899 at 10.34.1.142";
    const NOISE: &str = "2026-12-03T21:08:49.000Z,2.4,d13176c0,6 [FLog::Graphics] Frame rate 60";
    const LEAVE: &str = "2026-12-03T22:00:00Z,9,x,6 [FLog::Network] Client:Disconnect 1";

    #[test]
    fn relevant_lines() {
        assert!(is_relevant(ONBOARD));
        assert!(is_relevant(STATION));
        assert!(is_relevant(JOIN));
        assert!(is_relevant(
            "2026-12-03T21:08:50Z,3.0,x,6 [FLog::Output] Joined game placeid:696347899, userid:123"
        ));
        assert!(is_relevant(
            "2026-12-03T21:08:52.440Z,5,x,6 [FLog::CreatorOutput] [SCR_SETUP]: Initialisation Started"
        ));
        assert!(is_relevant(LEAVE));
        assert!(!is_relevant(NOISE));
        assert!(!is_relevant("Playing onboard announcement on {x}: but no FLog channel"));
    }

    #[test]
    fn splits_channel_and_message() {
        assert_eq!(
            split_line(JOIN),
            Some(("Output", "! Joining game 'c41e2f7a' place 696347899 at 10.34.1.142"))
        );
        assert_eq!(
            split_line(&format!("info: Roblox: {LEAVE}")),
            Some(("Network", "Client:Disconnect 1"))
        );
        assert_eq!(split_line("no channel here"), None);
    }

    #[test]
    fn session_follows_joins_and_leaves() {
        let mut s = Session::default();
        assert!(!s.in_scr());
        s.apply(JOIN);
        assert!(s.in_scr());
        s.apply(LEAVE);
        assert!(!s.in_scr());

        // another game, then SCR announcements (a private server's place id)
        s.apply("2026-12-03T21:08:48Z,2,x,6 [FLog::Output] ! Joining game 'a' place 1818 at 1.2.3.4");
        assert!(s.in_game && !s.scr);
        s.apply(ONBOARD);
        assert!(s.in_scr());
        s.apply(NOISE);
        assert!(s.in_scr());
    }
}
