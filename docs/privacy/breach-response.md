# Breach response

1. **Contain.** Revoke credentials, rotate the key encryption key (see [../security/encryption.md](../security/encryption.md)),
   pause affected brokers or the dispatcher (`docker compose stop dispatcher`).
2. **Assess** within hours: which data, how many people, which keys were exposed. Encrypted data without the keys is
   unintelligible; a leaked database together with `FM_MASTER_KEYS` is not.
3. **Notify the supervisory authority** without undue delay and where feasible within 72 hours of becoming aware,
   unless the breach is unlikely to result in a risk (Article 33).
4. **Inform affected people** when the risk is likely to be high (Article 34), in plain language, with advice.
5. **Document** every breach, including those not notified, with facts, effects and remedial action.
