# Runbook de Recuperación ante Desastres — MIBI ERP & Tienda Mayorista (< 15 min)

Este documento describe el procedimiento operativo estándar para restaurar desde cero la base PostgreSQL de **MIBI** utilizando un respaldo cifrado del sistema **Gold Standard (3-2-1-1-0)** sin depender de terceros ni exponer secretos.

---

## 0. Preparación única de llaves `age` (una sola vez, fuera del repositorio)

La llave privada **jamás** se sube a GitHub, Vercel ni al repositorio.

1. Generá un par de llaves `age` en tu estación de administración segura (Windows PowerShell):
   ```powershell
   winget install FiloSottile.age
   winget install Facebook.Zstandard
   age-keygen -o "$HOME\mibi-backup-key.txt"
   ```
2. Copiá únicamente la línea que comienza con `# public key: age1...` (sin el prefijo `# public key: `) y cargala en **GitHub Secrets -> `BACKUP_AGE_PUBLIC_KEY`**.
3. Guardá `$HOME\mibi-backup-key.txt` (que contiene `AGE-SECRET-KEY-...`) en al menos dos bóvedas offline (gestor de contraseñas + copia física/USB cifrada).

---

## 1. Descargar el respaldo cifrado y su manifiesto (< 3 min)

Elegí cualquiera de las dos bóvedas independientes:

### Opción A — Bóveda Inmutable Cloudflare R2 (WORM)
Descargá el último `.sql.zst.age` y su `.manifest.json` desde Cloudflare Dashboard -> R2 -> `<R2_BACKUP_BUCKET>/postgres/YYYY/MM/` o vía AWS CLI:

```powershell
aws s3 cp "s3://<R2_BACKUP_BUCKET>/postgres/2026/12/mibi_backup_2026-12-11_0400_AR.sql.zst.age" . --endpoint-url "https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com"
aws s3 cp "s3://<R2_BACKUP_BUCKET>/postgres/2026/12/mibi_backup_2026-12-11_0400_AR.sql.zst.age.manifest.json" . --endpoint-url "https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com"
```

### Opción B — GitHub Private Release (`mibi-db-backups`)
```powershell
gh release download mibi-db-backups --pattern "mibi_backup_2026-12-11_0400_AR.sql.zst.age*" --dir .
```

---

## 2. Verificar integridad SHA-256 + Descifrar y Descomprimir en Streaming (< 2 min)

Usá el script oficial del repositorio, que verifica el `SHA-256` en tiempo constante contra el `.manifest.json` antes de descifrar y encadena `age -d -> zstd -d` en memoria sin dejar archivos `.sql.zst` intermedios en disco:

```powershell
node scripts/restaurar-backup-mibi.mjs `
  --input .\mibi_backup_2026-12-11_0400_AR.sql.zst.age `
  --key "$HOME\mibi-backup-key.txt" `
  --manifest .\mibi_backup_2026-12-11_0400_AR.sql.zst.age.manifest.json `
  --output .\mibi_restore.sql
```

Si el archivo fue manipulado o quedó corrupto al descargarse, el script aborta antes de descifrar.

---

## 3. Restaurar en PostgreSQL 17 / Supabase limpio (< 5 min)

Creá un proyecto/base limpio (con `pgcrypto` habilitado y roles `anon`, `authenticated`, `service_role` si es un PostgreSQL vanilla) y ejecutá la restauración con tolerancia cero a errores (`ON_ERROR_STOP=1`):

```powershell
psql "<NUEVA_DB_URL>" -v ON_ERROR_STOP=1 -c "CREATE EXTENSION IF NOT EXISTS pgcrypto;"
psql "<NUEVA_DB_URL>" -v ON_ERROR_STOP=1 -f .\mibi_restore.sql
```

**Seguridad obligatoria:** inmediatamente después de confirmar la restauración, borrá el SQL en texto plano del disco:

```powershell
Remove-Item -Force .\mibi_restore.sql
```

---

## 4. Verificación SQL post-restauración (Paridad financiera + Modo Búnker RLS) (< 2 min)

Ejecutá esta consulta sobre `<NUEVA_DB_URL>` y compará los 3 totales financieros y el conteo contra los valores impresos en el `.manifest.json`:

```sql
SELECT
  (SELECT COUNT(*) FROM public.pedidos) AS total_pedidos,
  (SELECT COALESCE(SUM(total_facturado), 0)::numeric(20,2) FROM public.pedidos) AS sum_total_facturado,
  (SELECT COALESCE(SUM(monto_abonado), 0)::numeric(20,2) FROM public.pedidos) AS sum_monto_abonado,
  (SELECT COALESCE(SUM(monto_cheque), 0)::numeric(20,2) FROM public.pedidos) AS sum_monto_cheque,
  (SELECT COUNT(*) FROM pg_tables WHERE schemaname = 'public' AND rowsecurity = false) AS tablas_sin_rls;
```

Criterio obligatorio de aceptación:
- `sum_total_facturado`, `sum_monto_abonado` y `sum_monto_cheque` deben coincidir al centavo (`$0,00` de diferencia) con `financialChecksum` en el `.manifest.json`.
- `tablas_sin_rls` debe ser exactamente `0`.
- `SELECT last_value FROM public.pedidos_numero_seq;` y `SELECT last_value FROM public.guias_expreso_numero_seq;` deben reflejar los correlativos vigentes.

---

## 5. Cutover de `DATABASE_URL` y comprobación de aplicación (< 3 min)

1. Actualizá `DATABASE_URL` (y `SUPABASE_BACKUP_DB_URL` con el nuevo Session Pooler IPv4) en Vercel / entorno productivo y en GitHub Secrets.
2. Redesplegá o reiniciá la instancia y verificá login en `/login`, `/tienda/ingresar` y un pedido de lectura en el ERP.

---

## 6. Simulacro Trimestral Obligatorio (Drill Local)

Cada 90 días (primera semana de marzo, junio, septiembre y diciembre):
1. Descargá el último snapshot desde Cloudflare R2 (para validar la bóveda secundaria además de GitHub).
2. Ejecutá `scripts/restaurar-backup-mibi.mjs` con tu copia real de `$HOME\mibi-backup-key.txt` (confirma que tu llave offline no está corrupta ni extraviada).
3. Levantá un PostgreSQL 17 efímero local (`docker run --rm -d -e POSTGRES_PASSWORD=drill -e POSTGRES_DB=mibi_drill -p 127.0.0.1:5439:5432 postgres:17-alpine`), restaurá y verificá la consulta SQL del paso 4.
4. Eliminá el contenedor y el archivo `.sql` temporal al finalizar.
