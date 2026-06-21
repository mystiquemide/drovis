# DESIGN.md — Drovis Brand System

## Project: Drovis — Confidential Token Distribution Platform
## Hackathon: Zama Developer Program Mainnet Season 3
## Track: Special Bounty × TokenOps

---

## A. Brand Core

| Element | Direction |
|---|---|
| **Product** | Confidential airdrop and token distribution platform using FHE via TokenOps SDK |
| **Target Users** | Web3 project teams, token issuers, DAOs, VC-backed protocols |
| **Core Problem** | Every airdrop leaks recipient wallets, allocation sizes, and vesting schedules onchain |
| **Solution Emotion** | Relief. Control. "Your distributions stay your business." |
| **Brand Personality** | Stealthy, premium, trustworthy, minimal (Signal-app energy, not Discord) |
| **Emotional Hook** | "What you distribute is your business. The blockchain just enforces it." |
| **Positioning** | The first confidential airdrop platform built natively on Zama's TokenOps SDK |
| **Tone** | Confident, understated. No "revolutionary" claims. Privacy speaks for itself. |

---

## B. Naming

**Drovis** — "Drop" + "vis" (Latin: videre, to see). Selective visibility.

Prior art: ZERO companies, products, or brands. Validated via web search, X search, GitHub on 2026-06-20.

---

## C. Visual Identity

### Logo Direction
- **Symbol:** Stylized teardrop with horizontal cut line — the visible/invisible boundary
- **Wordmark:** `drovis` in lowercase, geometric sans-serif, tight tracking
- **The "o"** subtly incorporates the teardrop motif

### Color Palette

| Role | Color | Hex |
|---|---|---|
| Primary | Deep Navy | `#0F172A` |
| Accent | Electric Violet | `#7C3AED` |
| Secondary | Mint Glass | `#34D399` |
| Neutral | Slate Gray | `#64748B` |
| Surface | Off-black | `#1E1B4B` |

### Typography

| Use | Font |
|---|---|
| Headings | Satoshi (fallback: Inter) |
| Body | Inter |
| Code/Mono | JetBrains Mono |

### Visual Motifs
- **The Veil Line:** Horizontal gradient separating "public" from "private"
- **Encrypted Data Pattern:** `••••••` resolving to readable text on decryption
- **No:** Neon-on-black, hacker aesthetics, AI blob illustrations, em dashes

### Design References
- Linear (minimal UI, dark mode, confident whitespace)
- Privy (Web3 auth done cleanly)
- Rainbow Wallet (playful, not unserious)

---

## D. Mascot: "Dro"

### Concept
A teardrop-shaped guardian creature. Delivers sealed packages. Only reveals to intended recipient. Never looks inside.

### Design Specs
- **Silhouette:** Teardrop body (rounded top, tapered bottom)
- **Eyes:** One open (public verification), one half-lidded (privacy)
- **Color:** Navy body (#0F172A), violet glow (#7C3AED), mint highlights (#34D399)
- **Accessory:** Floating sealed envelope — violet when encrypted, mint when decrypted
- **Size:** Small (hummingbird/paperweight scale)

### Personality
Discreet, trustworthy, slightly mysterious. Calm posture. Not cute. Premium.

### State Expressions

| State | Eyes | Envelope | Posture |
|---|---|---|---|
| Default | Half-lidded | Sealed, violet glint | Floating neutral |
| Processing | Slightly open, focused | Glowing violet | Leaning toward it |
| Success | Mint crescent | Open, balance revealed | Satisfied, calm |
| Empty | Curious head tilt | None | Looking around |
| Error | Both narrow | Small "x" mark | Turned slightly away |

### Appearances
- Loading screen: Dro floating, envelope pulsing
- Campaign created: Fresh sealed envelope
- Recipient claiming: Dro handing envelope
- 404/error: Dro confused at empty space

### Anti-Patterns (DO NOT)
- Make Dro cute (no blush, no anime eyes, no waving)
- Add a mouth (communicates through eyes/posture only)
- Give it hands (envelope floats — FHE is magic)
- Ghost/phantom theming

---

## E. Product UX Flow

### User Journeys

**Journey 1: Project Creator**
1. Connect wallet → Landing page
2. "Create Campaign" → Form: name, token, recipient count
3. Upload recipient list (addresses + amounts) → Encrypted onchain
4. Review campaign → Deploy
5. Dashboard: view campaign status, encrypted totals, claim progress

**Journey 2: Recipient**
1. Connect wallet → See "You have a pending distribution"
2. Verify identity → EIP-712 signature
3. View encrypted allocation → Decrypt (user-only)
4. Claim tokens → Transaction confirmed
5. Success state with decrypted amount

### Key Screens
1. **Landing:** Hero + "Create Campaign" CTA + "Check Distribution" lookup
2. **Dashboard:** Active campaigns, encrypted totals, claim stats
3. **Create Campaign:** Form wizard (name → token → recipients → review → deploy)
4. **Campaign Detail:** Encrypted overview, recipient progress, reveal controls
5. **Recipient Claim:** Encrypted allocation view → decrypt → claim
6. **Empty States:** No campaigns yet, no distributions for this wallet

### Demo Flow for Judges
1. Creator creates a demo airdrop with 3 recipients
2. Show encrypted transaction on Sepolia Etherscan (opaque data)
3. Switch to Recipient 1 → verify allocation is encrypted
4. EIP-712 decrypt → "You received 500 DROVIS"
5. Claim transaction → success
6. Back to Creator → see 1/3 claimed, totals still encrypted

---

## F. Landing Page Direction

### Sections
1. **Hero:** "Distribute tokens. Keep amounts private." + Dro mascot + CTA
2. **How It Works:** 3-step visual (Create → Encrypt → Claim) with Dro at each step
3. **Why Confidential:** Before/after comparison — public airdrop vs Drovis
4. **Powered By:** Zama + TokenOps + ERC-7984 logos
5. **CTA Footer:** "Start your first confidential distribution"

### Build Protocol
When ready to build the landing page, load `sr71-method` skill for section-by-section execution with review gates.

---

## G. Pitch Deck Visual Direction

### Slide Structure (6 slides)
1. **Title:** Drovis logo + "Confidential Token Distribution" + Dro mascot
2. **Problem:** Public airdrop screenshot → "Everything leaks"
3. **Solution:** Drovis dashboard mockup → "Encrypted end-to-end"
4. **How:** FHE diagram (simplified) → Create → Encrypt → Claim
5. **Demo:** Video thumbnail or live link
6. **Why Now:** TokenOps SDK + Zama Protocol + ERC-7984 = production-ready

### Visual Tone
Dark navy backgrounds. Violet accent on key elements. Dro appears as slide transition anchor. Clean typography. No bullet-point walls.

---

## H. Generated Assets

| File | Description | Status |
|---|---|---|
| `assets/dro-mascot.png` | Dro mascot, transparent background | ✅ Generated |
| `assets/dro-mascot-proof.jpg` | Dro on navy background (proof) | ✅ Generated |
| `assets/dro-mascot-raw.jpg` | Original generation with white bg | ✅ Archived |

---

## I. Final Creative Direction

**Build first:** The claim/decrypt flow. It's the demo's wow moment.
**Avoid:** Over-polishing landing page before core flow works.
**What impresses judges:** Watching a public transaction that reveals nothing → private decryption that reveals everything. That 5-second transition IS the product.
