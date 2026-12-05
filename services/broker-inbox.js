import { pendingBrokerReplies, resolveBrokerReply } from './broker-replies.js';

if (process.argv[2] === '--resolve') {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  console.log(JSON.stringify(resolveBrokerReply(JSON.parse(input))));
} else {
  for (const row of pendingBrokerReplies()) console.log(JSON.stringify(row));
}
