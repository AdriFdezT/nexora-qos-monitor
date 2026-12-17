import os
from app import client
from datetime import datetime
from zoneinfo import ZoneInfo

inicio = os.environ["NEXORA_INICIO_UTC"]
fin = os.environ["NEXORA_FIN_UTC"]

query = f"""
SELECT *
FROM red_qos
WHERE (dispositivo = 'raspi01' OR host = 'raspi01')
  AND time >= timestamp '{inicio}'
  AND time <= timestamp '{fin}'
ORDER BY time ASC
"""

rows = client.query(query=query).to_pylist()

tz = ZoneInfo("America/La_Paz")

anterior = None

print(f"\nTotal: {len(rows)} mediciones\n")

for i, row in enumerate(rows, 1):
    t = row["time"]

    if isinstance(t, str):
        t = datetime.fromisoformat(t.replace("Z", "+00:00"))

    local = t.astimezone(tz)

    if anterior:
        minutos = (t - anterior).total_seconds() / 60
        intervalo = f"{minutos:.1f} min"
    else:
        intervalo = "-"

    print(
        f"{i:02d} | "
        f"{local.strftime('%Y-%m-%d %H:%M:%S')} | "
        f"desde anterior: {intervalo}"
    )

    anterior = t
