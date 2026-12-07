#!/bin/bash
# docker-mailserver runs this at the end of its setup, before the daemons start (deploy/mail/start.sh copies it into
# the configuration volume). It applies what docker-mailserver has no variable for.
set -euo pipefail

# Record SPF and DMARC results in the headers, never reject because of them: the inbound service sends replies that
# fail DMARC to operator review, and a broker with a broken SPF record must still be able to answer.
sed -i -E 's/^(HELO_reject|Mail_From_reject)[[:space:]]*=.*/\1 = False/' /etc/postfix-policyd-spf-python/policyd-spf.conf
sed -i -E 's/^RejectFailures[[:space:]].*/RejectFailures  false/' /etc/opendmarc.conf

# This server only receives mail: no submission ports (587 and 465) at all.
postconf -M# submission/inet 2>/dev/null || true
postconf -M# submissions/inet 2>/dev/null || true

# The replies mailbox is emptied by the inbound service after every poll. Reports (DMARC, TLS-RPT, postmaster and
# abuse mail) are deleted after TB_REPORTS_KEEP_DAYS days, every night.
if [[ -n ${TB_REPORTS_ACCOUNT:-} ]]; then
  printf '17 3 * * * root /usr/bin/doveadm expunge -u %s mailbox "*" savedbefore %sd\n' \
    "${TB_REPORTS_ACCOUNT}" "${TB_REPORTS_KEEP_DAYS:-90}" >/etc/cron.d/tarnblau-reports
  chmod 644 /etc/cron.d/tarnblau-reports
fi
