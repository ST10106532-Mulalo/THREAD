FROM node:24-bookworm-slim AS web
WORKDIR /src/ui
COPY ui/package.json ui/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY ui/*.tsx ui/*.ts ui/*.css ui/index.html ui/tsconfig.json ./
COPY ui/public/privacy.html public/
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:8.0-bookworm-slim AS build
WORKDIR /src
COPY global.json ./
COPY api/ThreadApi.csproj api/
RUN dotnet restore api/ThreadApi.csproj
COPY api/*.cs api/
COPY api/Migrations/*.cs api/Migrations/
COPY api/PostgresMigrations/*.cs api/PostgresMigrations/
COPY --from=web /src/api/wwwroot/ api/wwwroot/
RUN dotnet publish api/ThreadApi.csproj -c Release --no-restore -o /out -p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:8.0-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -m 700 -o app -g app /thread/.local/audio
WORKDIR /thread/api
COPY --from=build /out/ ./
COPY samples/notes.json /thread/samples/notes.json
COPY database/supabase-root.crt /thread/certs/supabase-root.crt
ENV THREAD_DATABASE_CA=/thread/certs/supabase-root.crt
ENV ASPNETCORE_ENVIRONMENT=Production THREAD_POSTGRES=true
USER app
EXPOSE 10000
ENTRYPOINT ["dotnet", "ThreadApi.dll"]
