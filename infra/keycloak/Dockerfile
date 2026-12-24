FROM quay.io/keycloak/keycloak:26.4 AS build
# Build-time options; everything else is runtime environment in docker-compose.yml.
ENV KC_DB=postgres KC_HEALTH_ENABLED=true KC_HTTP_RELATIVE_PATH=/auth
COPY themes/ /opt/keycloak/themes/
RUN /opt/keycloak/bin/kc.sh build

FROM quay.io/keycloak/keycloak:26.4
COPY --from=build /opt/keycloak/ /opt/keycloak/
COPY realm-dealrush.json /opt/keycloak/data/import/realm-dealrush.json
ENTRYPOINT ["/opt/keycloak/bin/kc.sh"]
