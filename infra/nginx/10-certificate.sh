#!/bin/sh
# Creates a self-signed certificate when the volume holds none, and renews one it made itself.
# A certificate you provide (fullchain.pem + privkey.pem) is never touched.
set -eu
dir=/etc/nginx/certs
crt=$dir/fullchain.pem
key=$dir/privkey.pem
marker=$dir/.self-signed

if [ -s "$crt" ] && [ -s "$key" ]; then
  [ -f "$marker" ] || { echo "certificate: using the provided one"; exit 0; }
  if openssl x509 -in "$crt" -noout -checkend 604800 >/dev/null \
     && openssl x509 -in "$crt" -noout -checkhost "$SERVER_NAME" | grep -q 'does match'; then
    exit 0
  fi
fi

echo "certificate: generating a self-signed one for $SERVER_NAME"
umask 077
# CA:FALSE, so trusting it locally never lets its key sign for other sites.
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -sha256 -days 365 \
  -keyout "$key" -out "$crt" -subj "/O=DealRush development/CN=$SERVER_NAME" \
  -addext "basicConstraints=critical,CA:FALSE" \
  -addext "keyUsage=critical,digitalSignature" \
  -addext "extendedKeyUsage=serverAuth" \
  -addext "subjectAltName=DNS:$SERVER_NAME,DNS:localhost,IP:127.0.0.1" 2>/dev/null
touch "$marker"
