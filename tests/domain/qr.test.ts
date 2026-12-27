import { describe, expect, it } from "vitest";
import { qrMatrix, qrPath } from "@/domain/qr";

const FINDER = [
  "1111111",
  "1000001",
  "1011101",
  "1011101",
  "1011101",
  "1000001",
  "1111111",
];

function corner(matrix: boolean[][], top: number, left: number): string[] {
  return FINDER.map((_, r) =>
    matrix[top + r]
      .slice(left, left + 7)
      .map((on) => (on ? "1" : "0"))
      .join(""),
  );
}

describe("qrMatrix", () => {
  it.each([
    ["a", 21],
    ["solana:7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", 33],
    [
      `solana:${"A".repeat(44)}?amount=104.27&spl-token=${"B".repeat(44)}&reference=${"C".repeat(44)}&label=Vibed&memo=pay_1234567890`,
      57,
    ],
  ])("sizes the code to the text: %s", (text, size) => {
    const matrix = qrMatrix(text);
    expect(matrix).toHaveLength(size);
    expect(matrix.every((row) => row.length === size)).toBe(true);
  });

  it("has the three finder patterns and the timing lines", () => {
    const matrix = qrMatrix("https://realized.example/r/abc123");
    const n = matrix.length;
    expect(corner(matrix, 0, 0)).toEqual(FINDER);
    expect(corner(matrix, 0, n - 7)).toEqual(FINDER);
    expect(corner(matrix, n - 7, 0)).toEqual(FINDER);
    for (let i = 8; i < n - 8; i += 1) {
      expect(matrix[6][i]).toBe(i % 2 === 0);
      expect(matrix[i][6]).toBe(i % 2 === 0);
    }
    // The module that is always dark.
    expect(matrix[n - 8][8]).toBe(true);
  });

  it("puts alignment patterns on the timing lines of larger codes", () => {
    // Found by decoding: a version 10 code without these does not scan.
    const matrix = qrMatrix("z".repeat(200));
    expect(matrix).toHaveLength(57);
    for (const [row, col] of [
      [6, 28],
      [28, 6],
      [28, 28],
      [50, 50],
    ]) {
      expect(matrix[row][col]).toBe(true);
      expect(matrix[row - 1][col]).toBe(false);
      expect(matrix[row][col + 1]).toBe(false);
      expect(matrix[row - 2][col]).toBe(true);
    }
  });

  it("is the same every time and differs for different text", () => {
    const a = JSON.stringify(qrMatrix("one"));
    expect(JSON.stringify(qrMatrix("one"))).toBe(a);
    expect(JSON.stringify(qrMatrix("two"))).not.toBe(a);
  });

  it("matches a code checked with a decoder", () => {
    // qrMatrix("REALIZED") as rows of bits. Decoded back to "REALIZED" with OpenCV.
    const rows = qrMatrix("REALIZED").map((row) =>
      row.map((on) => (on ? "1" : "0")).join(""),
    );
    expect(rows).toMatchSnapshot();
  });

  it("refuses text too long for the sizes it knows", () => {
    expect(() => qrMatrix("x".repeat(700))).toThrow(/too long/);
  });
});

describe("qrPath", () => {
  it("draws one square per dark module inside a quiet border", () => {
    const { path, size } = qrPath("a");
    expect(size).toBe(21 + 8);
    const dark = qrMatrix("a").flat().filter(Boolean).length;
    expect(path.match(/M/g)).toHaveLength(dark);
    expect(path.startsWith("M")).toBe(true);
  });
});
