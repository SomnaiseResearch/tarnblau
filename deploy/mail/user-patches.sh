#!/bin/bash
# docker-mailserver runs this at the end of its setup, before the daemons start (deploy/mail/start.sh copies it into
# the configuration volume). It applies what docker-mailserver has no variable for.
set -euo pipefail

# Record SPF and DMARC results in the headers, never reject because of them: the inbound service sends replies that
# fail DMARC to operator review, and a broker with a broken SPF record must still be able to answer.
sed -i -E 's/^(HELO_reject|Mail_From_reject)[[:space:]]*=.*/\1 = False/' /etc/postfix-policyd-spf-python/policyd-spf.conf
sed -i -E 's/^RejectFailures[[:space:]].*/RejectFailures  false/' /etc/opendmarc.conf

# Sign the headers that identify a letter as well (docker-mailserver leaves out Message-ID and Date), so a signature
# also shows which message was sent, when, and where replies go.
sed -i -E 's/^OmitHeaders[[:space:]].*/OmitHeaders             Return-Path, Received, Comments, Keywords, Bcc, Resent-Bcc, DKIM-Signature/' /etc/opendkim.conf
if ! grep -q '^SignHeaders' /etc/opendkim.conf; then
  echo 'SignHeaders             From, Reply-To, Subject, Date, Message-ID, To, Cc, In-Reply-To, References, MIME-Version, Content-Type, Auto-Submitted' >>/etc/opendkim.conf
fi

# Implicit TLS submission (465) is never used. Submission (587) exists only in relay mode (FM_MAIL_RELAY_HOST).
postconf -M# submissions/inet
if [[ ${FM_MAIL_MODE:-receive} != relay ]]; then
  postconf -M# submission/inet
fi
