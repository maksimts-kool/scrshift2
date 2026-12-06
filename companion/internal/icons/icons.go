package icons

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/color"
	"image/png"
)

type State string

const (
	StateReady   State = "ready"
	StateWaiting State = "waiting"
	StateProblem State = "problem"
	StateApp     State = "app"
)

var stateRGB = map[State][3]uint8{
	StateReady:   {0x2E, 0x9E, 0x4F}, // green
	StateWaiting: {0xE0, 0x9B, 0x1A}, // amber
	StateProblem: {0xD3, 0x3B, 0x3B}, // red
	StateApp:     {0x19, 0x76, 0xD2}, // SCR blue
}

func trainPart(px, py, n float64) string {
	// body: rounded rectangle
	bx0, bx1, by0, by1 := 0.30*n, 0.70*n, 0.20*n, 0.72*n
	rad := 0.08 * n
	if px >= bx0 && px <= bx1 && py >= by0 && py <= by1 {
		cx := px
		if cx < bx0+rad {
			cx = bx0 + rad
		} else if cx > bx1-rad {
			cx = bx1 - rad
		}
		cy := py
		if cy < by0+rad {
			cy = by0 + rad
		} else if cy > by1-rad {
			cy = by1 - rad
		}
		if (px-cx)*(px-cx)+(py-cy)*(py-cy) <= rad*rad {
			// windscreen cutout
			if px >= 0.36*n && px <= 0.64*n && py >= 0.28*n && py <= 0.46*n {
				return "hole"
			}
			// headlights cutout
			for _, lx := range []float64{0.39 * n, 0.61 * n} {
				dx := px - lx
				dy := py - 0.61*n
				if dx*dx+dy*dy <= (0.045*n)*(0.045*n) {
					return "hole"
				}
			}
			return "white"
		}
	}
	// wheels / skirt
	if px >= 0.36*n && px <= 0.64*n && py >= 0.74*n && py <= 0.80*n {
		return "white"
	}
	return ""
}

// DrawRGBA renders a 4x supersampled coloured disc with a white train front.
func DrawRGBA(state State, size int) *image.RGBA {
	rgb, ok := stateRGB[state]
	if !ok {
		rgb = stateRGB[StateWaiting]
	}
	const ss = 4
	n := float64(size * ss)
	c := (n - 1) / 2.0
	r := n/2.0 - 0.5
	r2 := r * r

	img := image.NewRGBA(image.Rect(0, 0, size, size))
	const k = ss * ss
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			var accA, accR, accG, accB int
			for sy := 0; sy < ss; sy++ {
				for sx := 0; sx < ss; sx++ {
					px := float64(x*ss + sx)
					py := float64(y*ss + sy)
					dx := px - c
					dy := py - c
					if dx*dx+dy*dy > r2 {
						continue
					}
					part := trainPart(px, py, n)
					accA += 255
					if part == "white" {
						accR += 255
						accG += 255
						accB += 255
					} else {
						accR += int(rgb[0])
						accG += int(rgb[1])
						accB += int(rgb[2])
					}
				}
			}
			a := accA / k
			if a > 0 {
				samples := accA / 255
				img.SetRGBA(x, y, color.RGBA{
					R: uint8(accR / samples),
					G: uint8(accG / samples),
					B: uint8(accB / samples),
					A: uint8(a),
				})
			}
		}
	}
	return img
}

// DrawARGB32 returns network-byte-order ARGB32 pixels for StatusNotifierItem IconPixmap.
func DrawARGB32(state State, size int) []byte {
	img := DrawRGBA(state, size)
	out := make([]byte, size*size*4)
	idx := 0
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			c := img.RGBAAt(x, y)
			out[idx] = c.A
			out[idx+1] = c.R
			out[idx+2] = c.G
			out[idx+3] = c.B
			idx += 4
		}
	}
	return out
}

// DrawPNG encodes the rendered train icon as PNG bytes.
func DrawPNG(state State, size int) []byte {
	var buf bytes.Buffer
	_ = png.Encode(&buf, DrawRGBA(state, size))
	return buf.Bytes()
}

// DrawICO encodes a multi-size PNG-compressed Windows .ico file.
func DrawICO(state State, sizes []int) []byte {
	pngs := make([][]byte, len(sizes))
	for i, s := range sizes {
		pngs[i] = DrawPNG(state, s)
	}
	var buf bytes.Buffer
	// ICONDIR header: reserved=0, type=1 (icon), count=len(sizes)
	_ = binary.Write(&buf, binary.LittleEndian, uint16(0))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(1))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(len(sizes)))

	offset := uint32(6 + 16*len(sizes))
	for i, s := range sizes {
		dim := uint8(s)
		if s >= 256 {
			dim = 0
		}
		buf.WriteByte(dim)                                           // width
		buf.WriteByte(dim)                                           // height
		buf.WriteByte(0)                                             // color count
		buf.WriteByte(0)                                             // reserved
		_ = binary.Write(&buf, binary.LittleEndian, uint16(1))       // planes
		_ = binary.Write(&buf, binary.LittleEndian, uint16(32))      // bit count
		_ = binary.Write(&buf, binary.LittleEndian, uint32(len(pngs[i])))
		_ = binary.Write(&buf, binary.LittleEndian, offset)
		offset += uint32(len(pngs[i]))
	}
	for _, p := range pngs {
		buf.Write(p)
	}
	return buf.Bytes()
}
