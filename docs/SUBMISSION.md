# Hackathon Submission Checklist

**Zama Developer Program Mainnet Season 3 — Special Bounty Track × TokenOps**
**Deadline:** July 7, 2026, 23:59 AOE
**Project:** Drovis — Confidential Token Distribution

---

## Before Submitting

Confirm each item below before hitting submit.

### Smart Contract & Onchain

- [ ] Confidential airdrop deployed on Sepolia via TokenOps factory
- [ ] At least one campaign with 3+ recipients funded with encrypted amounts
- [ ] Deployment transaction visible on Sepolia Etherscan (encrypted data only, no plaintext amounts)
- [ ] At least one recipient has successfully claimed tokens
- [ ] Claim transaction(s) confirmed and visible on Sepolia Etherscan

### Frontend

- [ ] Frontend is live and publicly accessible (Vercel or equivalent)
- [ ] Create flow: CSV upload → review → deploy → fund → sign works end-to-end
- [ ] Claim flow: wallet connect → eligibility check → decrypt → claim works end-to-end
- [ ] Wallet connection works (RainbowKit, Sepolia network)
- [ ] Error states handled: not eligible, already claimed, wrong network, wallet not connected
- [ ] Tested claim flow with sufficient Sepolia ETH for gas (faucet links provided on claim page)
- [ ] Responsive layout (desktop + mobile)
- [ ] No console errors in production build

### Video Pitch (3 minutes max)

- [ ] Video recorded (under 3 minutes per submission rules)
- [ ] Shows full demo flow: create campaign → recipient claims
- [ ] Explains why confidential airdrops matter (no front-running, no amount leakage)
- [ ] Highlights TokenOps SDK usage (factory, hooks, EIP-712 claims)
- [ ] Uploaded to YouTube/Vimeo/Loom (unlisted is fine)

### Submission Form

- [ ] Project name: Drovis
- [ ] One-line description filled
- [ ] Repo URL: https://github.com/MystiqueMide/drovis
- [ ] Demo URL: drovis.vercel.app
- [ ] Video link added
- [ ] All required fields completed
- [ ] Submitted before July 7, 2026 23:59 AOE

### Social

- [ ] Posted on X (Twitter) tagging @zama and using #ZamaDeveloperProgram
- [ ] Post includes a screenshot or short clip of the demo

### Final Verification

- [ ] Full end-to-end walkthrough completed in under 3 minutes
- [ ] Tested with a fresh wallet (not the deployer)
- [ ] Tested on both desktop Chrome and mobile Safari
- [ ] README is clear and submission-quality
- [ ] License file present (MIT)

---

## Notes

- The TokenOps confidential airdrop factory is pre-deployed and OpenZeppelin-audited on Sepolia. No custom smart contract deployment is needed.
- All FHE encryption and EIP-712 signing happens through the SDK. The demo should emphasize that amounts are encrypted onchain and only visible to authorized recipients.
- If anything breaks during the demo, the video can be re-recorded. The live frontend is the fallback.
- Claim recipients need Sepolia ETH for gas. Both the decrypt (FHE.allow) and claim transactions require ETH. The claim page shows faucet links when a connected wallet has less than 0.01 ETH.
