type Fingerprints = {
  textSha256: string | null;
  htmlSha256: string | null;
  subjectSha256?: string;
};

function outputFingerprints({ textSha256, htmlSha256, subjectSha256 }: Fingerprints): Fingerprints {
  return { textSha256, htmlSha256, subjectSha256 };
}

if (process.argv[2] === '--fingerprint') {
  try {
    let input = '';
    process.stdin.setEncoding('utf8');
    for await (const chunk of process.stdin) {
      input += chunk;
      if (Buffer.byteLength(input) > 1024) throw new Error();
    }
    const request: unknown = JSON.parse(input);
    const key = process.env.PRIVACY_RESEND_INBOUND_KEY;
    if (!key || !request || typeof request !== 'object' || !('id' in request) || typeof request.id !== 'string')
      throw new Error();
    const { inspectBrokerReply } = await import('./broker-replies.ts');
    const { broker, exact, referenced } = await inspectBrokerReply(request.id, key);
    console.log(JSON.stringify({
      broker,
      exact: outputFingerprints(exact),
      ...(referenced && { referenced: { ...outputFingerprints(referenced), referenceMode: referenced.referenceMode } }),
    }));
  } catch {
    console.error('Antwort-Fingerabdruck nicht verfügbar.');
    process.exitCode = 1;
  }
} else {
  const { pendingBrokerReplies, resolveBrokerReply } = await import('./broker-replies.ts');
  if (process.argv[2] === '--resolve') {
    let input = '';
    for await (const chunk of process.stdin) input += chunk;
    console.log(JSON.stringify(resolveBrokerReply(JSON.parse(input))));
  } else {
    for (const row of pendingBrokerReplies()) console.log(JSON.stringify(row));
  }
}
