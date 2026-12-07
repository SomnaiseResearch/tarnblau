# DPIA screening (Article 35 GDPR)

A data protection impact assessment is required when processing is likely to result in a high risk. Criteria from the
EDPB guidelines on DPIAs that may apply to an instance of Vergissmich:

| Criterion | Assessment |
| --- | --- |
| Large-scale processing | Depends on the number of users. A hosted service with many users should assume yes. |
| Matching or combining datasets | The service combines a person's identifiers to file requests; it does not combine datasets of different controllers. |
| Sensitive data | Not requested; may appear in broker replies. |
| Vulnerable data subjects | Not targeted, but people who want to be hard to find (for example after stalking or domestic violence) are likely among the users. |
| Systematic monitoring | No. |
| New technologies | No. |

Recommendation: an operator of a public, hosted service should carry out a DPIA, documenting the risks of a breach
of the profile store, of wrong recipients (stale broker addresses) and of overreaching disclosures to brokers, and the
measures in [toms.md](toms.md) that address them. [dpia.md](dpia.md) is a draft of that assessment. In Germany, an
operator whose processing requires a DPIA must also appoint a data protection officer (section 38(1) sentence 2 BDSG).
