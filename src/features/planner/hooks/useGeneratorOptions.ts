import { useMemo, useState } from "react";
import { generateShift } from "../../../core/generator/generateShift";
import type { Shift } from "../../../core/generator/types";
import {
  RANDOM_OPERATOR,
  data,
  stationsForOperator,
  trainByName,
  trainsForOperator,
} from "../../../data";

export type LengthMode = "legs" | "minutes";

/** The shift generator's form: operator, length, sign-on station and train. */
export function useGeneratorOptions(initialOperator: string | null) {
  const [operator, setOperatorState] = useState<string>(
    initialOperator ?? data.operators[0]?.name ?? RANDOM_OPERATOR,
  );
  const [mode, setMode] = useState<LengthMode>("minutes");
  const [legsTarget, setLegsTarget] = useState(4);
  const [minutesTarget, setMinutesTarget] = useState(90);
  const [startStation, setStartStation] = useState<string | null>(null);
  const [desiredTrain, setDesiredTrain] = useState<string | null>(null);

  const randomOperator = operator === RANDOM_OPERATOR;
  const stationOptions = useMemo(() => stationsForOperator(operator), [operator]);
  const trainOptions = useMemo(() => trainsForOperator(operator), [operator]);

  const setOperator = (op: string) => {
    setOperatorState(op);
    setStartStation(null); // stations differ per operator
    setDesiredTrain(null); // and so does the rolling stock
  };

  /** a new shift from the current choices, or null if none can be built */
  const generate = (): Shift | null => {
    // Random operator: if a train is pinned, roll only among operators that
    // actually run it, so the choice can't fight the random draw.
    let op = operator;
    if (randomOperator) {
      const t = desiredTrain ? trainByName.get(desiredTrain) : null;
      const ops = t ? data.operators.filter((o) => t.operators.includes(o.name)) : data.operators;
      const from = ops.length > 0 ? ops : data.operators;
      op = from[Math.floor(Math.random() * from.length)].name;
    }
    return generateShift(data, {
      operator: op,
      mode,
      target: mode === "legs" ? legsTarget : minutesTarget,
      // A specific sign-on station only makes sense with a specific operator.
      startStation: randomOperator ? null : startStation,
      train: desiredTrain,
    });
  };

  return {
    operator,
    setOperator,
    randomOperator,
    mode,
    setMode,
    legsTarget,
    setLegsTarget,
    minutesTarget,
    setMinutesTarget,
    startStation,
    setStartStation,
    desiredTrain,
    setDesiredTrain,
    stationOptions,
    trainOptions,
    generate,
  };
}
