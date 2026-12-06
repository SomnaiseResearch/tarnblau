# DPIA screening (Article 35 GDPR)

A data protection impact assessment is required when processing is likely to result in a high risk. Criteria from the
EDPB guidelines on DPIAs that may apply to an instance of Forget Me:

| Criterion | Assessment |
| --- | --- |
| Large-scale processing | Depends on the number of users. A hosted service with many users should assume yes. |
| Matching or combining datasets | The service combines a person's identifiers to file requests; it does not combine datasets of different controllers. |
| Sensitive data | Not requested; may appear in broker replies. |
| Vulnerable data subjects | Not targeted. |
| Systematic monitoring | No. |
| New technologies | No. |

Recommendation: an operator of a public, hosted service should carry out a DPIA, documenting the risks of a breach
of the profile store, of wrong recipients (stale broker addresses) and of overreaching disclosures to brokers, and the
measures in [toms.md](toms.md) that address them.
