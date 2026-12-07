#!/bin/sh
# The mail-certs service (Compose profile "mail"): copies the certificate that Caddy obtained for FM_MAIL_HOSTNAME
# (deploy/Caddyfile.mail) into the mail_tls volume, and again after every renewal. The mail server itself never sees
# Caddy's storage, which also holds the private key of the website. docker-mailserver reloads the new files on its own.
set -eu

host=$(printf '%s' "${FM_MAIL_HOSTNAME:-}" | tr '[:upper:]' '[:lower:]')
interval=${FM_MAIL_CERT_INTERVAL:-300}

if [ "${FM_MAIL_TLS:-caddy}" != caddy ]; then
  echo "FM_MAIL_TLS=${FM_MAIL_TLS}: the mail server brings its own certificate, nothing to copy"
  exec sleep 2147483647
fi
case ${FM_MAIL_CERT_ISSUER:-acme} in
  acme) issuer_dir=acme-v02.api.letsencrypt.org-directory ;;
  internal) issuer_dir=local ;;
  *) echo "FM_MAIL_CERT_ISSUER must be acme or internal" >&2; exit 1 ;;
esac
if [ -z "${host}" ]; then
  echo "set FM_MAIL_HOSTNAME" >&2
  exit 1
fi

source_dir=/caddy/caddy/certificates/${issuer_dir}/${host}
umask 077
waited=0
while :; do
  if [ -s "${source_dir}/${host}.crt" ] && [ -s "${source_dir}/${host}.key" ]; then
    if ! cmp -s "${source_dir}/${host}.crt" /out/cert.pem || ! cmp -s "${source_dir}/${host}.key" /out/key.pem; then
      cp "${source_dir}/${host}.key" /out/key.pem.tmp
      cp "${source_dir}/${host}.crt" /out/cert.pem.tmp
      chmod 644 /out/cert.pem.tmp
      mv /out/key.pem.tmp /out/key.pem
      mv /out/cert.pem.tmp /out/cert.pem
      echo "copied the certificate of ${host}"
    fi
    sleep "${interval}"
  else
    if [ $((waited % 60)) -eq 0 ]; then
      echo "waiting for Caddy to obtain a certificate for ${host} (its DNS A record and ports 80/443 must reach Caddy)"
    fi
    waited=$((waited + 5))
    sleep 5
  fi
done
