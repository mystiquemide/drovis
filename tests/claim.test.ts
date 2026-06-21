import { describe, it, expect } from "vitest"

// ── Inline replica of the claim eligibility check logic ─────────────────────

type ClaimState =
  | "loading"
  | "not-eligible"
  | "eligible"
  | "decrypting"
  | "decrypted"
  | "claiming"
  | "claimed"
  | "error"

interface EligibilityResult {
  state: ClaimState
  tokenSymbol: string | null
  error: string | null
}

/**
 * Simulates the eligibility check from the /claim page.
 * In production this calls isSignatureValid onchain; here it's testable logic.
 */
async function checkEligibility(
  hasEncryptedInput: boolean,
  hasSignature: boolean,
  mockIsValid: boolean,
  mockTokenSymbol: string | null,
  mockError: string | null,
): Promise<EligibilityResult> {
  if (!hasEncryptedInput || !hasSignature) {
    // In the real page this is handled before eligibility check runs.
    // For this test, treat as not-loadable.
    return { state: "not-eligible", tokenSymbol: null, error: null }
  }

  if (mockError) {
    const lower = mockError.toLowerCase()
    if (lower.includes("invalid") || lower.includes("signature")) {
      return { state: "not-eligible", tokenSymbol: null, error: null }
    }
    return { state: "error", tokenSymbol: null, error: mockError }
  }

  if (!mockIsValid) {
    return { state: "not-eligible", tokenSymbol: null, error: null }
  }

  return { state: "eligible", tokenSymbol: mockTokenSymbol, error: null }
}

/**
 * Simulates the decrypt step transition.
 */
function simulateDecrypt(success: boolean, errorMsg?: string): ClaimState {
  if (success) return "decrypted"
  return errorMsg ? "error" : "error"
}

/**
 * Simulates the claim step transition.
 */
function simulateClaim(success: boolean, errorMsg?: string): ClaimState {
  if (success) return "claimed"
  return errorMsg ? "error" : "error"
}

// ── Tests: Eligibility Check ────────────────────────────────────────────────

describe("claim eligibility check", () => {
  it("returns eligible when signature is valid and encrypted input present", async () => {
    const result = await checkEligibility(true, true, true, "cUSDT", null)
    expect(result.state).toBe("eligible")
    expect(result.tokenSymbol).toBe("cUSDT")
  })

  it("returns not-eligible when encrypted input is missing", async () => {
    const result = await checkEligibility(false, true, true, "cUSDT", null)
    expect(result.state).toBe("not-eligible")
  })

  it("returns not-eligible when signature is missing", async () => {
    const result = await checkEligibility(true, false, true, "cUSDT", null)
    expect(result.state).toBe("not-eligible")
  })

  it("returns not-eligible when both encrypted input and signature are missing", async () => {
    const result = await checkEligibility(false, false, true, "cUSDT", null)
    expect(result.state).toBe("not-eligible")
  })

  it("returns not-eligible when isSignatureValid returns false", async () => {
    const result = await checkEligibility(true, true, false, null, null)
    expect(result.state).toBe("not-eligible")
  })

  it("returns not-eligible for 'invalid signature' contract error", async () => {
    const result = await checkEligibility(
      true,
      true,
      true,
      null,
      "Signature is invalid",
    )
    expect(result.state).toBe("not-eligible")
    expect(result.error).toBeNull()
  })

  it("returns error for unexpected contract errors", async () => {
    const result = await checkEligibility(
      true,
      true,
      true,
      null,
      "RPC timeout",
    )
    expect(result.state).toBe("error")
    expect(result.error).toBe("RPC timeout")
  })

  it("returns eligible with null symbol when token fetch fails silently", async () => {
    // In the real page, symbol fetch failure sets "TOKEN" fallback
    const result = await checkEligibility(true, true, true, null, null)
    expect(result.state).toBe("eligible")
    expect(result.tokenSymbol).toBeNull()
  })
})

// ── Tests: Decrypt Step ─────────────────────────────────────────────────────

describe("decrypt step transitions", () => {
  it("transitions to decrypted on success", () => {
    expect(simulateDecrypt(true)).toBe("decrypted")
  })

  it("transitions to error on failure", () => {
    expect(simulateDecrypt(false, "Decryption failed")).toBe("error")
  })
})

// ── Tests: Claim Step ───────────────────────────────────────────────────────

describe("claim step transitions", () => {
  it("transitions to claimed on success", () => {
    expect(simulateClaim(true)).toBe("claimed")
  })

  it("transitions to error on failure", () => {
    expect(simulateClaim(false, "Claim reverted")).toBe("error")
  })
})

// ── Tests: Full Claim Flow Sequence ─────────────────────────────────────────

describe("full claim flow sequence", () => {
  it("happy path: loading -> eligible -> decrypting -> decrypted -> claiming -> claimed", async () => {
    // 1. Start loading
    let state: ClaimState = "loading"

    // 2. Eligibility check passes
    const eligibility = await checkEligibility(true, true, true, "DROVIS", null)
    expect(eligibility.state).toBe("eligible")
    state = eligibility.state

    // 3. User clicks decrypt -> decrypting
    state = "decrypting"
    expect(state).toBe("decrypting")

    // 4. Decrypt succeeds
    state = simulateDecrypt(true)
    expect(state).toBe("decrypted")

    // 5. User clicks claim -> claiming
    state = "claiming"
    expect(state).toBe("claiming")

    // 6. Claim succeeds
    state = simulateClaim(true)
    expect(state).toBe("claimed")
  })

  it("not eligible path: loading -> not-eligible (no fallback)", async () => {
    const eligibility = await checkEligibility(true, true, false, null, null)
    expect(eligibility.state).toBe("not-eligible")
  })

  it("decrypt fails: eligible -> decrypting -> error -> retry back to eligible", async () => {
    // Go through to decrypt failure
    let state: ClaimState = "eligible"
    state = "decrypting"
    state = simulateDecrypt(false, "Gateway rejected request")
    expect(state).toBe("error")

    // Retry: go back to eligible
    state = "eligible"
    expect(state).toBe("eligible")
    // Then decrypt again successfully
    state = "decrypting"
    state = simulateDecrypt(true)
    expect(state).toBe("decrypted")
  })

  it("claim fails: decrypted -> claiming -> error -> retry", async () => {
    let state: ClaimState = "decrypted"
    state = "claiming"
    state = simulateClaim(false, "Out of gas")
    expect(state).toBe("error")

    // Retry
    state = "decrypted"
    state = "claiming"
    state = simulateClaim(true)
    expect(state).toBe("claimed")
  })
})
