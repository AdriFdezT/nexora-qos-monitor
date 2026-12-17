import os
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
import json

from app import client

PERFILES_FILE = os.getenv("NEXORA_PERFILES_FILE", "config/perfiles_medicion.json")

CAMPANAS = [p.strip() for p in os.getenv("NEXORA_CAMPANAS", "").split(",") if p.strip()]
if not CAMPANAS:
    raise RuntimeError("Configura NEXORA_CAMPANAS con los IDs autorizados.")

TZ_BO = ZoneInfo("America/La_Paz")


def parse_fecha(valor):
    if isinstance(valor, datetime):
        fecha = valor
    else:
        fecha = datetime.fromisoformat(str(valor).replace("Z", "+00:00"))

    if fecha.tzinfo is None:
        fecha = fecha.replace(tzinfo=timezone.utc)

    return fecha.astimezone(timezone.utc)


def mejor_ventana_24h(rows):
    if not rows:
        return None

    mediciones = []

    for row in rows:
        try:
            fecha = parse_fecha(row["time"])
            mediciones.append((fecha, row))
        except Exception:
            pass

    mediciones.sort(key=lambda x: x[0])

    if not mediciones:
        return None

    mejor_inicio = None
    mejor_fin = None
    mejor_cantidad = -1

    j = 0

    for i in range(len(mediciones)):
        inicio = mediciones[i][0]
        fin = inicio + timedelta(hours=24)

        if j < i:
            j = i

        while j < len(mediciones) and mediciones[j][0] < fin:
            j += 1

        cantidad = j - i

        if cantidad > mejor_cantidad:
            mejor_cantidad = cantidad
            mejor_inicio = inicio
            mejor_fin = fin

    seleccionadas = [
        row
        for fecha, row in mediciones
        if mejor_inicio <= fecha < mejor_fin
    ]

    return {
        "inicio": mejor_inicio,
        "fin": mejor_fin,
        "cantidad": mejor_cantidad,
        "rows": seleccionadas,
    }


with open(PERFILES_FILE, "r", encoding="utf-8") as f:
    perfiles = json.load(f)

perfiles = {p["id"]: p for p in perfiles}

print("\n" + "=" * 90)
print("REVISIÓN DE CAMPAÑAS NEXORA — VENTANAS DE 24 HORAS")
print("=" * 90)

for perfil_id in CAMPANAS:

    perfil = perfiles[perfil_id]

    inicio = parse_fecha(perfil["fechaInicioUtc"])

    if perfil.get("fechaFinUtc"):
        fin = parse_fecha(perfil["fechaFinUtc"])
    else:
        fin = datetime.now(timezone.utc)

    query = f"""
    SELECT *
    FROM red_qos
    WHERE (dispositivo = 'raspi01' OR host = 'raspi01')
      AND time >= timestamp '{inicio.isoformat()}'
      AND time <= timestamp '{fin.isoformat()}'
    ORDER BY time ASC
    """

    table = client.query(query=query)
    rows = table.to_pylist()

    resultado = mejor_ventana_24h(rows)

    print()
    print("-" * 90)
    print(perfil["nombre"])
    print(f"Ubicación: {perfil.get('ubicacion')}")
    print(
        f"Plan: {perfil.get('planDescargaMbps')} / "
        f"{perfil.get('planSubidaMbps')} Mbps"
    )
    print(f"Mediciones totales dentro del perfil: {len(rows)}")

    if not resultado:
        print("NO SE ENCONTRARON MEDICIONES")
        continue

    inicio_bo = resultado["inicio"].astimezone(TZ_BO)
    fin_bo = resultado["fin"].astimezone(TZ_BO)

    print(
        "Ventana propuesta: "
        f"{inicio_bo.strftime('%Y-%m-%d %H:%M:%S')} → "
        f"{fin_bo.strftime('%Y-%m-%d %H:%M:%S')}"
    )

    print(
        f"Mediciones dentro de esas 24 h: "
        f"{resultado['cantidad']}"
    )

print()
print("=" * 90)
