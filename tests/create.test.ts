import { describe, it, expect } from "vitest"

// ── CSV Parser (inline replica of the parseCSV from /create page) ──────────

interface RecipientEntry {
  address: `0x${string}`
  amount: string
}

function parseCSV(text: string): RecipientEntry[] | string {
  const lines = text.trim().split("\n").filter(Boolean)
  if (lines.length === 0) return "CSV is empty"

  const entries: RecipientEntry[] = []
  for (let i = 0; i < lines.length; i++) {
    const parts = lines[i].split(",").map((s) => s.trim())
    if (parts.length < 2) return `Line ${i + 1}: expected "address,amount"`

    // Strip surrounding double quotes from each field (CSV quote handling)
    const addr = parts[0].replace(/^"|"$/g, "")
    const amt = parts[1].replace(/^"|"$/g, "")

    if (!addr.startsWith("0x") || addr.length !== 42)
      return `Line ${i + 1}: invalid address "${addr}"`
    const amtNum = Number(amt)
    if (isNaN(amtNum) || amtNum <= 0 || !Number.isInteger(amtNum))
      return `Line ${i + 1}: amount must be a positive integer (no decimals) "${amt}"`

    entries.push({ address: addr as `0x${string}`, amount: amt })
  }
  return entries
}

// ── State Transition Logic (from /create page) ─────────────────────────────

type Step =
  | "token"
  | "recipients"
  | "review"
  | "deploying"
  | "funding"
  | "success"
  | "error"

function canAdvance(
  currentStep: Step,
  payload: { tokenAddress: string; recipientCount: number; csvError: string | null },
): Step | null {
  if (currentStep === "error") return null

  switch (currentStep) {
    case "token": {
      if (!payload.tokenAddress) return null
      return "recipients"
    }
    case "recipients": {
      if (payload.recipientCount === 0 || payload.csvError) return null
      return "review"
    }
    case "review": {
      if (!payload.tokenAddress || payload.recipientCount === 0) return null
      return "deploying"
    }
    case "deploying": {
      return "funding"
    }
    case "funding": {
      return "success"
    }
    default:
      return null
  }
}

function goBack(currentStep: Step): Step | null {
  switch (currentStep) {
    case "recipients":
      return "token"
    case "review":
      return "recipients"
    default:
      return null
  }
}

// ── Tests: CSV Parsing ──────────────────────────────────────────────────────

describe("parseCSV", () => {
  it("parses a valid single-entry CSV", () => {
    const input = "0x1234567890abcdef1234567890abcdef12345678,1000"
    const result = parseCSV(input)
    expect(Array.isArray(result)).toBe(true)
    if (Array.isArray(result)) {
      expect(result).toHaveLength(1)
      expect(result[0].address).toBe("0x1234567890abcdef1234567890abcdef12345678")
      expect(result[0].amount).toBe("1000")
    }
  })

  it("parses a valid multi-entry CSV", () => {
    const input = [
      "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa,500",
      "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb,250",
      "0xcccccccccccccccccccccccccccccccccccccccc,750",
    ].join("\n")
    const result = parseCSV(input)
    expect(Array.isArray(result)).toBe(true)
    if (Array.isArray(result)) {
      expect(result).toHaveLength(3)
      expect(result[1].address).toBe("0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")
      expect(result[1].amount).toBe("250")
    }
  })

  it("rejects an empty CSV", () => {
    const result = parseCSV("")
    expect(typeof result).toBe("string")
    expect(result).toBe("CSV is empty")
  })

  it("rejects a CSV with whitespace-only lines", () => {
    const result = parseCSV("   \n   \n   ")
    expect(typeof result).toBe("string")
    expect(result).toBe("CSV is empty")
  })

  it("rejects a line with missing amount", () => {
    const input = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    const result = parseCSV(input)
    expect(typeof result).toBe("string")
    expect(result).toContain("expected")
  })

  it("rejects an invalid address (too short)", () => {
    const input = "0x123,1000"
    const result = parseCSV(input)
    expect(typeof result).toBe("string")
    expect(result).toContain("invalid address")
  })

  it("rejects an address without 0x prefix", () => {
    const input = "aaaaaabbbbbbccccccddddeeeeefffff00000000,1000"
    const result = parseCSV(input)
    expect(typeof result).toBe("string")
    expect(result).toContain("invalid address")
  })

  it("rejects a non-integer amount", () => {
    const input = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa,100.5"
    const result = parseCSV(input)
    expect(typeof result).toBe("string")
    expect(result).toContain("positive integer")
  })

  it("rejects a negative amount", () => {
    const input = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa,-100"
    const result = parseCSV(input)
    expect(typeof result).toBe("string")
    expect(result).toContain("positive integer")
  })

  it("rejects a zero amount", () => {
    const input = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa,0"
    const result = parseCSV(input)
    expect(typeof result).toBe("string")
    expect(result).toContain("positive integer")
  })

  it("rejects a non-numeric amount", () => {
    const input = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa,abc"
    const result = parseCSV(input)
    expect(typeof result).toBe("string")
    expect(result).toContain("positive integer")
  })

  it("trims whitespace from values", () => {
    const input = "  0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  ,  1000  "
    const result = parseCSV(input)
    expect(Array.isArray(result)).toBe(true)
    if (Array.isArray(result)) {
      expect(result[0].amount).toBe("1000")
    }
  })

  it("reports the correct line number on error in multi-line CSV", () => {
    const lines = [
      "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa,100", // valid
      "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb,invalid", // error on line 2
    ]
    const result = parseCSV(lines.join("\n"))
    expect(typeof result).toBe("string")
    expect(result).toContain("Line 2")
  })

  it("parses quoted CSV fields", () => {
    const input = `"0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","1000"`
    const result = parseCSV(input)
    expect(Array.isArray(result)).toBe(true)
    if (Array.isArray(result)) {
      expect(result).toHaveLength(1)
      expect(result[0].address).toBe("0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
      expect(result[0].amount).toBe("1000")
    }
  })

  it("parses CSV with mixed quoted and unquoted fields", () => {
    const input = [
      `"0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",500`,
      `0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb,"250"`,
      `"0xcccccccccccccccccccccccccccccccccccccccc","750"`,
    ].join("\n")
    const result = parseCSV(input)
    expect(Array.isArray(result)).toBe(true)
    if (Array.isArray(result)) {
      expect(result).toHaveLength(3)
      expect(result[0].amount).toBe("500")
      expect(result[1].amount).toBe("250")
      expect(result[2].amount).toBe("750")
    }
  })
})

// ── Tests: State Transitions ────────────────────────────────────────────────

describe("create flow state transitions", () => {
  const validPayload = {
    tokenAddress: "0x3333333333333333333333333333333333333333",
    recipientCount: 3,
    csvError: null,
  } as const

  it("advances from token to recipients when token is set", () => {
    expect(canAdvance("token", validPayload)).toBe("recipients")
  })

  it("does not advance from token when token is empty", () => {
    expect(canAdvance("token", { ...validPayload, tokenAddress: "" })).toBeNull()
  })

  it("advances from recipients to review when recipients are valid", () => {
    expect(canAdvance("recipients", validPayload)).toBe("review")
  })

  it("does not advance from recipients when count is zero", () => {
    expect(
      canAdvance("recipients", { ...validPayload, recipientCount: 0 }),
    ).toBeNull()
  })

  it("does not advance from recipients when csvError is set", () => {
    expect(
      canAdvance("recipients", { ...validPayload, csvError: "bad csv" }),
    ).toBeNull()
  })

  it("advances from review to deploying", () => {
    expect(canAdvance("review", validPayload)).toBe("deploying")
  })

  it("advances from deploying to funding", () => {
    expect(canAdvance("deploying", validPayload)).toBe("funding")
  })

  it("advances from funding to success", () => {
    expect(canAdvance("funding", validPayload)).toBe("success")
  })

  it("does not advance from error", () => {
    expect(canAdvance("error", validPayload)).toBeNull()
  })

  it("goes back from recipients to token", () => {
    expect(goBack("recipients")).toBe("token")
  })

  it("goes back from review to recipients", () => {
    expect(goBack("review")).toBe("recipients")
  })

  it("cannot go back from token", () => {
    expect(goBack("token")).toBeNull()
  })
})
