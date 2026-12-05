import { publishAutomaticPolicy } from './pilot.ts';

let payload = '';
for await (const chunk of process.stdin) payload += chunk;
const publication = publishAutomaticPolicy(JSON.parse(payload));
console.log(
  JSON.stringify({
    approvedRoutes: publication.routes,
    validUntil: new Date(publication.validUntil).toISOString(),
  }),
);
