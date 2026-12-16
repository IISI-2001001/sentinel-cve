FROM maven:3.9-eclipse-temurin-21 AS backend

WORKDIR /build

COPY java-backend/pom.xml ./pom.xml
COPY java-backend/src ./src
RUN mvn -B -q clean package -DskipTests

FROM eclipse-temurin:21-jre-alpine

WORKDIR /app

RUN addgroup -S sentinel && adduser -S sentinel -G sentinel \
    && mkdir -p /app/config && chown -R sentinel:sentinel /app

COPY --from=backend --chown=sentinel:sentinel /build/target/sentinel-cve-server.jar /app/app.jar

USER sentinel

EXPOSE 5173

ENTRYPOINT ["java","-jar","/app/app.jar"]
