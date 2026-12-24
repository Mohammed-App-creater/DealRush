FROM nginx:1.28-alpine
RUN apk add --no-cache openssl \
 && rm -rf /etc/nginx/conf.d/* /docker-entrypoint.d/10-* /docker-entrypoint.d/15-* /docker-entrypoint.d/30-* \
 && mkdir -p /etc/nginx/certs /etc/nginx/snippets \
 && chown -R nginx:nginx /etc/nginx/conf.d /etc/nginx/certs /var/cache/nginx
COPY nginx.conf /etc/nginx/nginx.conf
COPY snippets/ /etc/nginx/snippets/
COPY templates/ /etc/nginx/templates/
COPY html/ /usr/share/nginx/html/
COPY --chmod=755 10-certificate.sh /docker-entrypoint.d/10-certificate.sh
# Only these variables are substituted; nginx's own $variables stay untouched.
ENV TUNNEL_HOST=""
ENV NGINX_ENVSUBST_FILTER="^(PUBLIC_URL|SERVER_NAME|TUNNEL_HOST|HSTS_MAX_AGE)$"
USER nginx
EXPOSE 8080 8443
