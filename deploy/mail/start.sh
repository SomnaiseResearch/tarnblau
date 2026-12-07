#!/bin/bash
# Entrypoint of the optional "mail" service (Compose profile "mail", docker-mailserver).
#
# On every start it renders the docker-mailserver configuration from the FM_* variables, creates the DKIM keys on
# first use, provides the TLS certificate and then hands over to supervisord, which starts docker-mailserver as usual.
#
#   receive (default)  MX for broker replies, read by the inbound service over IMAPS. Outbound mail is disabled.
#   relay              FM_MAIL_RELAY_HOST is set: the dispatcher may also submit mail on port 587 (internal network
#                      only, SMTP AUTH, DKIM signed), which is relayed through that host. This server never delivers
#                      mail to recipient servers itself.
#
# See docs/self-hosting.md ("Your own mail server") and docs/adr/0006-own-mail-server-for-receiving.md.
set -euo pipefail

readonly CONFIG_DIR=/tmp/docker-mailserver
readonly STATIC_DIR=/opt/forget-me/mail
readonly CADDY_TLS_DIR=/run/forget-me/mail-tls
readonly CA_EXPORT_DIR=/run/forget-me/mail-ca
readonly DKIM_BITS=2048

log() { printf '%s forget-me mail: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
die() {
  log "error: $*"
  exit 1
}

is_domain() { [[ $1 =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$ ]]; }

# Prints the lower-cased domain of an e-mail address.
address_domain() {
  local address=${1,,} domain
  [[ ${address} =~ ^[a-z0-9._%+-]+@([^@]+)$ ]] || die "'$1' is not a valid e-mail address"
  domain=${BASH_REMATCH[1]}
  is_domain "${domain}" || die "'$1' is not a valid e-mail address"
  printf '%s' "${domain}"
}

# Secrets end up in URLs (FM_SMTP_URL, FM_IMAP_URL), so only URL-safe characters are accepted.
require_secret() {
  local name=$1 value=${!1:-}
  [[ ${#value} -ge 24 ]] || die "set ${name} to a random value of at least 24 characters (npm run keys -- --mail)"
  [[ ${value} =~ ^[A-Za-z0-9._~-]+$ ]] || die "${name} may only contain letters, digits and . _ ~ -"
}

# Replaces a file only when its content changed, so docker-mailserver's change detection stays quiet.
write_if_changed() {
  local target=$1 mode=${2:-644} tmp
  tmp=$(mktemp "${target}.XXXXXX")
  cat >"${tmp}"
  if [[ -f ${target} ]] && cmp -s "${tmp}" "${target}"; then
    rm -f "${tmp}"
  else
    chmod "${mode}" "${tmp}"
    mv "${tmp}" "${target}"
  fi
}

stored_hash() {
  local accounts=${CONFIG_DIR}/postfix-accounts.cf
  [[ -f ${accounts} ]] || return 0
  awk -F'|' -v account="$1" '$1 == account { print $2; exit }' "${accounts}"
}

# SHA512-CRYPT hash for an account; keeps the stored hash (and its salt) while it still matches the password.
hash_password() {
  # shellcheck disable=SC2016 # a regular expression with literal dollar signs, not an expansion
  local account=$1 password=$2 current salt pattern='^\{SHA512-CRYPT\}\$6\$([^$]+)\$'
  current=$(stored_hash "${account}")
  if [[ ${current} =~ ${pattern} ]]; then
    salt=${BASH_REMATCH[1]}
    if [[ "{SHA512-CRYPT}$(openssl passwd -6 -salt "${salt}" -stdin <<<"${password}")" == "${current}" ]]; then
      printf '%s' "${current}"
      return
    fi
  fi
  printf '{SHA512-CRYPT}%s' "$(openssl passwd -6 -stdin <<<"${password}")"
}

# --- Settings ------------------------------------------------------------------------------------------------------

MAIL_HOSTNAME=${FM_MAIL_HOSTNAME:-}
MAIL_HOSTNAME=${MAIL_HOSTNAME,,}
is_domain "${MAIL_HOSTNAME}" || die "set FM_MAIL_HOSTNAME to the host name of the MX, for example mx1.forgetme.example"
[[ $(hostname -f) == "${MAIL_HOSTNAME}" ]] || log "warning: container host name $(hostname -f) differs from FM_MAIL_HOSTNAME"

INBOUND_DOMAIN=${FM_INBOUND_DOMAIN:-}
INBOUND_DOMAIN=${INBOUND_DOMAIN,,}
is_domain "${INBOUND_DOMAIN}" || die "set FM_INBOUND_DOMAIN to the domain that receives replies"
REQUESTS_FROM=${FM_REQUESTS_FROM:-}
REQUESTS_FROM=${REQUESTS_FROM,,}
ACCOUNT_FROM=${FM_ACCOUNT_FROM:-}
ACCOUNT_FROM=${ACCOUNT_FROM,,}
REQUESTS_DOMAIN=$(address_domain "${REQUESTS_FROM}")
ACCOUNT_DOMAIN=$(address_domain "${ACCOUNT_FROM}")

RECEIVE_SENDERS=${FM_MAIL_RECEIVE_SENDERS:-1}
[[ ${RECEIVE_SENDERS} =~ ^[01]$ ]] || die "FM_MAIL_RECEIVE_SENDERS must be 0 or 1"

REPLIES_ACCOUNT=replies@${INBOUND_DOMAIN}
REPORTS_ACCOUNT=reports@${INBOUND_DOMAIN}
DISPATCHER_ACCOUNT=dispatcher@${INBOUND_DOMAIN}
require_secret FM_MAIL_IMAP_PASSWORD

# Domains this server receives mail for. The sender domains need their MX record pointing here.
MAIL_DOMAINS=("${INBOUND_DOMAIN}")
if [[ ${RECEIVE_SENDERS} == 1 ]]; then MAIL_DOMAINS+=("${REQUESTS_DOMAIN}" "${ACCOUNT_DOMAIN}"); fi
mapfile -t MAIL_DOMAINS < <(printf '%s\n' "${MAIL_DOMAINS[@]}" | sort -u)
mapfile -t SIGNING_DOMAINS < <(printf '%s\n' "${REQUESTS_DOMAIN}" "${ACCOUNT_DOMAIN}" | sort -u)

MODE=receive
RELAY_TARGET=${FM_MAIL_RELAY_HOST:-}
RELAY_TARGET=${RELAY_TARGET,,}
if [[ -n ${RELAY_TARGET} ]]; then
  if [[ ${RELAY_TARGET} =~ ^\[([a-z0-9.-]+)\](:([0-9]{1,5}))?$ || ${RELAY_TARGET} =~ ^([a-z0-9.-]+)(:([0-9]{1,5}))?$ ]]; then
    RELAY_TARGET="[${BASH_REMATCH[1]}]:${BASH_REMATCH[3]:-587}"
  else
    die "FM_MAIL_RELAY_HOST must look like smtp.provider.example:587"
  fi
  MODE=relay
  require_secret FM_MAIL_SUBMISSION_PASSWORD
  if [[ -n ${FM_MAIL_RELAY_USER:-} || -n ${FM_MAIL_RELAY_PASSWORD:-} ]]; then
    [[ ${FM_MAIL_RELAY_USER:-} =~ ^[^[:space:]:]+$ ]] || die "FM_MAIL_RELAY_USER must be set and contain no spaces or colons"
    [[ ${FM_MAIL_RELAY_PASSWORD:-} =~ ^[^[:space:]]+$ ]] || die "FM_MAIL_RELAY_PASSWORD must be set and contain no spaces"
  fi
fi

DKIM_SELECTOR=${FM_MAIL_DKIM_SELECTOR:-fm1}
DKIM_SELECTOR=${DKIM_SELECTOR,,}
[[ ${DKIM_SELECTOR} =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$ ]] || die "FM_MAIL_DKIM_SELECTOR must be a DNS label"

TLS_MODE=${FM_MAIL_TLS:-caddy}

mkdir -p "${CONFIG_DIR}"

# --- Accounts and addresses ----------------------------------------------------------------------------------------

# Mailboxes: replies (read by the inbound service), reports (DMARC, TLS-RPT, postmaster, abuse; read by the operator
# with doveadm) and, while relaying, the login of the dispatcher. None of them accepts mail addressed to it directly.
reports_hash=$(stored_hash "${REPORTS_ACCOUNT}")
[[ -n ${reports_hash} ]] || reports_hash="{SHA512-CRYPT}$(openssl rand -base64 48 | openssl passwd -6 -stdin)"
{
  printf '%s|%s\n' "${REPLIES_ACCOUNT}" "$(hash_password "${REPLIES_ACCOUNT}" "${FM_MAIL_IMAP_PASSWORD}")"
  printf '%s|%s\n' "${REPORTS_ACCOUNT}" "${reports_hash}"
  if [[ ${MODE} == relay ]]; then
    printf '%s|%s\n' "${DISPATCHER_ACCOUNT}" "$(hash_password "${DISPATCHER_ACCOUNT}" "${FM_MAIL_SUBMISSION_PASSWORD}")"
  fi
} | write_if_changed "${CONFIG_DIR}/postfix-accounts.cf" 600

{
  for domain in "${MAIL_DOMAINS[@]}"; do
    printf 'postmaster@%s %s\n' "${domain}" "${REPORTS_ACCOUNT}"
    printf 'abuse@%s %s\n' "${domain}" "${REPORTS_ACCOUNT}"
  done
  printf 'dmarc@%s %s\n' "${INBOUND_DOMAIN}" "${REPORTS_ACCOUNT}"
  printf 'tlsrpt@%s %s\n' "${INBOUND_DOMAIN}" "${REPORTS_ACCOUNT}"
  # Brokers that answer the From address instead of Reply-To; the inbound service matches these by In-Reply-To.
  if [[ ${RECEIVE_SENDERS} == 1 ]]; then
    printf '%s %s\n' "${REQUESTS_FROM}" "${REPLIES_ACCOUNT}" "${ACCOUNT_FROM}" "${REPLIES_ACCOUNT}"
  fi
} | sort -u -k1,1 | write_if_changed "${CONFIG_DIR}/postfix-virtual.cf"

# Exactly the reply addresses of packages/mail/src/inbound.ts (replyAddress, replyTokenFrom): r-<20 base32>@domain.
printf '/^r-[a-z2-7]{20}@%s$/ %s\n' "${INBOUND_DOMAIN//./\\.}" "${REPLIES_ACCOUNT}" |
  write_if_changed "${CONFIG_DIR}/postfix-regexp.cf"

for account in "${REPLIES_ACCOUNT}" "${REPORTS_ACCOUNT}" "${DISPATCHER_ACCOUNT}"; do
  printf '%s 550 5.1.1 User unknown\n' "${account}"
done | write_if_changed "${CONFIG_DIR}/postfix-receive-access.cf"

# The dispatcher may only use the two sender addresses (reject_sender_login_mismatch on port 587).
{
  if [[ ${MODE} == relay ]]; then
    printf '%s %s\n' "${REQUESTS_FROM}" "${DISPATCHER_ACCOUNT}" "${ACCOUNT_FROM}" "${DISPATCHER_ACCOUNT}"
  fi
} | sort -u -k1,1 | write_if_changed "${CONFIG_DIR}/fm-sender-logins.cf"

# --- Postfix and Dovecot overrides ---------------------------------------------------------------------------------

{
  printf '# Rendered by deploy/mail/start.sh (mode: %s). Change the FM_* variables instead of this file.\n' "${MODE}"
  printf 'header_checks = pcre:/etc/postfix/maps/header_checks.pcre, pcre:%s/fm-header-checks.pcre\n' "${CONFIG_DIR}"
  # A milter that fails must not let unverified mail through: answer 4xx, senders retry.
  printf 'milter_default_action = tempfail\n'
  printf 'smtpd_tls_received_header = yes\n'
  printf 'smtpd_sender_login_maps = texthash:%s/fm-sender-logins.cf\n' "${CONFIG_DIR}"
  if [[ ${MODE} == receive ]]; then
    printf 'default_transport = error:5.7.1 This server does not send mail\n'
    printf 'relay_transport = error:5.7.1 This server does not send mail\n'
  fi
} | write_if_changed "${CONFIG_DIR}/postfix-main.cf"

printf '%s\n' 'submission/inet/smtpd_sender_restrictions=reject_sender_login_mismatch,permit_sasl_authenticated,reject' |
  write_if_changed "${CONFIG_DIR}/postfix-master.cf"

write_if_changed "${CONFIG_DIR}/fm-header-checks.pcre" <"${STATIC_DIR}/header-checks.pcre"
write_if_changed "${CONFIG_DIR}/dovecot.cf" <"${STATIC_DIR}/dovecot.cf"
write_if_changed "${CONFIG_DIR}/user-patches.sh" <"${STATIC_DIR}/user-patches.sh"

# --- DKIM ----------------------------------------------------------------------------------------------------------

# One RSA key per sender domain and selector, created once and kept in the mail_config volume (back it up). Keys of
# earlier selectors stay on disk for a rotation, but only the current selector signs.
key_table='' signing_table=''
for domain in "${SIGNING_DOMAINS[@]}"; do
  key_dir=${CONFIG_DIR}/opendkim/keys/${domain}
  if [[ ! -s ${key_dir}/${DKIM_SELECTOR}.private ]]; then
    mkdir -p "${key_dir}"
    opendkim-genkey --bits="${DKIM_BITS}" --subdomains --domain="${domain}" --selector="${DKIM_SELECTOR}" \
      --directory="${key_dir}"
    log "created the DKIM key ${DKIM_SELECTOR}._domainkey.${domain}"
  fi
  key_table+="${DKIM_SELECTOR}._domainkey.${domain} ${domain}:${DKIM_SELECTOR}:/etc/opendkim/keys/${domain}/${DKIM_SELECTOR}.private"$'\n'
  signing_table+="*@${domain} ${DKIM_SELECTOR}._domainkey.${domain}"$'\n'
  log "DKIM record to publish: docker compose exec mail cat ${key_dir}/${DKIM_SELECTOR}.txt"
done
printf '%s' "${key_table}" | write_if_changed "${CONFIG_DIR}/opendkim/KeyTable"
printf '%s' "${signing_table}" | write_if_changed "${CONFIG_DIR}/opendkim/SigningTable"
printf '127.0.0.1\nlocalhost\n' | write_if_changed "${CONFIG_DIR}/opendkim/TrustedHosts"

# --- TLS -----------------------------------------------------------------------------------------------------------

case ${TLS_MODE} in
  caddy)
    # Caddy obtains the certificate for FM_MAIL_HOSTNAME (deploy/Caddyfile.mail); the mail-certs service copies it.
    cert=${CADDY_TLS_DIR}/cert.pem
    key=${CADDY_TLS_DIR}/key.pem
    wait_seconds=${FM_MAIL_TLS_WAIT_SECONDS:-900}
    for ((waited = 0; ; waited += 5)); do
      [[ -s ${cert} && -s ${key} ]] && break
      ((waited < wait_seconds)) || die "no TLS certificate for ${MAIL_HOSTNAME} after ${wait_seconds} s (see the mail-certs logs)"
      ((waited % 60 == 0)) && log "waiting for the TLS certificate of ${MAIL_HOSTNAME} from Caddy"
      sleep 5
    done
    ;;
  self-signed)
    # Local test mode only: a throwaway CA, exported for the containers that connect to this server.
    tls_dir=${CONFIG_DIR}/ssl/self-signed
    cert=${tls_dir}/cert.pem
    key=${tls_dir}/key.pem
    if ! openssl x509 -checkend 86400 -noout -in "${cert}" >/dev/null 2>&1; then
      mkdir -p "${tls_dir}"
      (
        umask 077
        cd "${tls_dir}"
        openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 90 -subj '/CN=Forget Me local test CA' \
          -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign' \
          -keyout ca-key.pem -out ca.pem 2>/dev/null
        openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj "/CN=${MAIL_HOSTNAME}" \
          -keyout key.pem -out request.pem 2>/dev/null
        printf 'subjectAltName=DNS:%s\nbasicConstraints=CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n' \
          "${MAIL_HOSTNAME}" >extensions.cnf
        openssl x509 -req -in request.pem -CA ca.pem -CAkey ca-key.pem -CAcreateserial -days 89 -extfile extensions.cnf \
          -out cert.pem 2>/dev/null
        rm -f request.pem extensions.cnf
        chmod 644 ca.pem cert.pem
      )
      log "created a local test certificate for ${MAIL_HOSTNAME}"
    fi
    if [[ -d ${CA_EXPORT_DIR} ]]; then
      install -m 644 "${tls_dir}/ca.pem" "${CA_EXPORT_DIR}/ca.pem.tmp"
      mv "${CA_EXPORT_DIR}/ca.pem.tmp" "${CA_EXPORT_DIR}/ca.pem"
    fi
    ;;
  *) die "FM_MAIL_TLS must be caddy or self-signed" ;;
esac

# --- Hand over to docker-mailserver --------------------------------------------------------------------------------

# FM_MAIL_MODE is read by user-patches.sh, which docker-mailserver runs at the end of its setup.
export FM_MAIL_MODE=${MODE} SSL_TYPE=manual SSL_CERT_PATH=${cert} SSL_KEY_PATH=${key}
if [[ ${MODE} == relay ]]; then
  export DEFAULT_RELAY_HOST=${RELAY_TARGET}
  if [[ -n ${FM_MAIL_RELAY_USER:-} ]]; then export RELAY_USER=${FM_MAIL_RELAY_USER} RELAY_PASSWORD=${FM_MAIL_RELAY_PASSWORD}; fi
  log "relay mode: the dispatcher submits on port 587, mail leaves through ${RELAY_TARGET}"
else
  unset DEFAULT_RELAY_HOST RELAY_HOST RELAY_USER RELAY_PASSWORD
  log "receive mode: MX for ${MAIL_DOMAINS[*]}, outbound mail is disabled"
fi
unset FM_MAIL_IMAP_PASSWORD FM_MAIL_SUBMISSION_PASSWORD FM_MAIL_RELAY_PASSWORD
exec supervisord -c /etc/supervisor/supervisord.conf
