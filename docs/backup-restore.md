# Backups and restores

All app data lives in PostgreSQL. There are no uploaded files to back up: workbooks are read in memory and not kept.

## Railway's built-in backups

On the Postgres service, open **Backups** and turn on scheduled backups (daily is a sensible default). Restore from the same screen. A restore replaces the database, so take a fresh backup first.

## Manual backup

Use the Postgres service's public connection URL (Railway: Postgres → Connect).

```bash
pg_dump --format=custom --no-owner --dbname "$DATABASE_URL" --file "affiliates-$(date +%Y%m%d-%H%M).dump"
```

Store dumps somewhere private. They contain everything, including any personal details an admin chose to import. Never commit them: `.gitignore` blocks `*.dump`.

## Restore

To a fresh, empty database:

```bash
pg_restore --no-owner --dbname "$TARGET_DATABASE_URL" affiliates-20261217-0900.dump
```

To overwrite an existing database (destructive):

```bash
pg_restore --clean --if-exists --no-owner --dbname "$TARGET_DATABASE_URL" affiliates-20261217-0900.dump
```

Then redeploy the app, or run `npx prisma migrate deploy`, so the schema matches the code.

## Check a backup

Restore it to a scratch database now and then, and open the app against it. A backup that has never been restored is a guess.

## Removing personal details

An admin can delete one creator's personal details from their profile (Notes & history tab). Old dumps still hold them, so expire dumps on a schedule that fits your data policy.
