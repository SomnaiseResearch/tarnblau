#!/bin/bash
# docker-mailserver runs this at the end of its setup, before the daemons start (deploy/mail/start.sh copies it into
# the configuration volume). It applies what docker-mailserver has no variable for.
set -euo pipefail

# Record SPF and DMARC results in the headers, never reject because of them: the inbound service sends replies that
# fail DMARC to operator review, and a broker with a broken SPF record must still be able to answer.
sed -i -E 's/^(HELO_reject|Mail_From_reject)[[:space:]]*=.*/\1 = False/' /etc/postfix-policyd-spf-python/policyd-spf.conf
sed -i -E 's/^RejectFailures[[:space:]].*/RejectFailures  false/' /etc/opendmarc.conf

# When the sender's own domain publishes no DMARC record, its organizational domain's record applies (RFC 7489,
# section 6.6.3): a broker's helpdesk at <name>.zendesk.com answers under zendesk.com's policy, a broker's
# mail.example.com under example.com's. OpenDMARC finds the organizational domain only with the public suffix list;
# without it "only the presented domain will be evaluated" (opendmarc.conf.sample, 1.4.2), so such mail was recorded
# as dmarc=none: genuine answers could never pass, and forged ones never failed.
if [[ -f /usr/share/publicsuffix/public_suffix_list.dat ]]; then
  sed -i -E '/^PublicSuffixList[[:space:]]/d' /etc/opendmarc.conf
  echo 'PublicSuffixList  /usr/share/publicsuffix/public_suffix_list.dat' >>/etc/opendmarc.conf
fi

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
