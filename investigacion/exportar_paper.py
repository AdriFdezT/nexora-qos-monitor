from app import client
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from statistics import mean, median, stdev
import csv
import json
import os
import re

PERFILES_FILE = os.getenv("NEXORA_PERFILES_FILE", "config/perfiles_medicion.json")

SALIDA = os.getenv("NEXORA_SALIDA", "salida_investigacion")

CAMPANAS = [p.strip() for p in os.getenv("NEXORA_CAMPANAS", "").split(",") if p.strip()]
if not CAMPANAS:
    raise RuntimeError("Configura NEXORA_CAMPANAS con los IDs autorizados.")

TZ_BO = ZoneInfo("America/La_Paz")
ESPERADAS_24H = 72


def parse_fecha(valor):
    if isinstance(valor, datetime):
        fecha = valor
    else:
        fecha = datetime.fromisoformat(
            str(valor).replace("Z", "+00:00")
        )

    if fecha.tzinfo is None:
        fecha = fecha.replace(tzinfo=timezone.utc)

    return fecha.astimezone(timezone.utc)


def valor(row, *nombres):
    for nombre in nombres:
        if nombre in row:
            v = row.get(nombre)

            if v is not None:
                return v

    return None


def numero(v):
    try:
        if v is None:
            return None
        return float(v)
    except Exception:
        return None


def percentil(valores, p):
    valores = sorted(
        float(v) for v in valores
        if v is not None
    )

    if not valores:
        return None

    if len(valores) == 1:
        return valores[0]

    posicion = (len(valores) - 1) * p

    inferior = int(posicion)
    superior = min(inferior + 1, len(valores) - 1)

    fraccion = posicion - inferior

    return (
        valores[inferior]
        + (valores[superior] - valores[inferior]) * fraccion
    )


def estadisticas(valores):
    datos = [
        float(v) for v in valores
        if v is not None
    ]

    if not datos:
        return {
            "n": 0,
            "media": None,
            "mediana": None,
            "desv_est": None,
            "min": None,
            "p05": None,
            "p25": None,
            "p75": None,
            "p95": None,
            "max": None,
        }

    return {
        "n": len(datos),
        "media": mean(datos),
        "mediana": median(datos),
        "desv_est": stdev(datos) if len(datos) > 1 else 0,
        "min": min(datos),
        "p05": percentil(datos, 0.05),
        "p25": percentil(datos, 0.25),
        "p75": percentil(datos, 0.75),
        "p95": percentil(datos, 0.95),
        "max": max(datos),
    }


def mejor_ventana_24h(rows):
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

        while (
            j < len(mediciones)
            and mediciones[j][0] < fin
        ):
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
        "rows": seleccionadas,
    }


def nombre_archivo(texto):
    texto = texto.lower().strip()
    texto = re.sub(r"[^a-z0-9]+", "_", texto)
    return texto.strip("_")


os.makedirs(SALIDA, exist_ok=True)

with open(PERFILES_FILE, "r", encoding="utf-8") as f:
    perfiles_originales = json.load(f)

perfiles = {
    p["id"]: p
    for p in perfiles_originales
}

datos_maestros = []
resumen_calidad = []
resumen_metricas = []

metricas = {
    "latencia_ms": [],
    "jitter_ms": [],
    "perdida_pct": [],
    "tes_ms": [],
    "tees_pct": [],
    "http_ms": [],
    "ookla_down_mbps": [],
    "ookla_up_mbps": [],
    "iperf_down_mbps": [],
    "iperf_up_mbps": [],
    "cvb_pct": [],
    "cvs_pct": [],
}


for numero_campana, perfil_id in enumerate(CAMPANAS, 1):

    perfil = perfiles[perfil_id]

    perfil_inicio = parse_fecha(
        perfil["fechaInicioUtc"]
    )

    if perfil.get("fechaFinUtc"):
        perfil_fin = parse_fecha(
            perfil["fechaFinUtc"]
        )
    else:
        perfil_fin = datetime.now(timezone.utc)

    query = f"""
    SELECT *
    FROM red_qos
    WHERE (dispositivo = 'raspi01'
           OR host = 'raspi01')
      AND time >= timestamp '{perfil_inicio.isoformat()}'
      AND time <= timestamp '{perfil_fin.isoformat()}'
    ORDER BY time ASC
    """

    table = client.query(query=query)
    rows = table.to_pylist()

    ventana = mejor_ventana_24h(rows)

    if not ventana:
        print(
            f"Sin datos para {perfil['nombre']}"
        )
        continue

    seleccion = ventana["rows"]

    inicio_local = (
        ventana["inicio"]
        .astimezone(TZ_BO)
    )

    fin_local = (
        ventana["fin"]
        .astimezone(TZ_BO)
    )

    plan_down = numero(
        perfil.get("planDescargaMbps")
    )

    plan_up = numero(
        perfil.get("planSubidaMbps")
    )

    filas_campana = []

    anterior = None

    for indice, row in enumerate(seleccion, 1):

        tiempo_utc = parse_fecha(row["time"])
        tiempo_local = tiempo_utc.astimezone(TZ_BO)

        if anterior is None:
            intervalo_min = None
        else:
            intervalo_min = (
                tiempo_utc - anterior
            ).total_seconds() / 60

        anterior = tiempo_utc

        latencia = numero(valor(
            row,
            "latencia_promedio_ms",
            "latency_ms",
            "lat_ms",
        ))

        jitter = numero(valor(
            row,
            "jitter_ms",
            "jit_ms",
        ))

        perdida = numero(valor(
            row,
            "perdida_porcentaje",
            "packet_loss",
            "pp_pct",
        ))

        tes = numero(valor(
            row,
            "tes_ms",
        ))

        tees = numero(valor(
            row,
            "tees_pct",
        ))

        http = numero(valor(
            row,
            "http_ms",
            "tiempo_respuesta_promedio_ms",
        ))

        ookla_down = numero(valor(
            row,
            "ookla_vb_mbps",
            "vb_mbps",
            "download_mbps",
        ))

        ookla_up = numero(valor(
            row,
            "ookla_vs_mbps",
            "vs_mbps",
            "upload_mbps",
        ))

        iperf_down = numero(valor(
            row,
            "iperf_vb_mbps",
        ))

        iperf_up = numero(valor(
            row,
            "iperf_vs_mbps",
        ))

        cvb = (
            ookla_down / plan_down * 100
            if ookla_down is not None
            and plan_down
            else None
        )

        cvs = (
            ookla_up / plan_up * 100
            if ookla_up is not None
            and plan_up
            else None
        )

        fila = {
            "campana_num": numero_campana,
            "campana_id": perfil_id,
            "campana": perfil["nombre"],
            "ubicacion": perfil.get(
                "ubicacion", ""
            ),
            "direccion_referencia": perfil.get(
                "direccionReferencia", ""
            ),
            "tecnologia_acceso": perfil.get(
                "tecnologiaAcceso", ""
            ),
            "plan_descarga_mbps": plan_down,
            "plan_subida_mbps": plan_up,

            "medicion_num": indice,

            "timestamp_utc":
                tiempo_utc.isoformat(),

            "timestamp_bolivia":
                tiempo_local.isoformat(),

            "fecha":
                tiempo_local.strftime(
                    "%Y-%m-%d"
                ),

            "hora":
                tiempo_local.strftime(
                    "%H:%M:%S"
                ),

            "intervalo_desde_anterior_min":
                intervalo_min,

            "proveedor_perfil":
                perfil.get("proveedor", ""),

            "proveedor_detectado": valor(
                row,
                "proveedor_detectado",
                "proveedor",
                "proveedor_reconocido",
            ),

            "tipo_conexion": valor(
                row,
                "tipo_conexion",
                "tipoConexion",
            ),

            "interfaz_red": valor(
                row,
                "interfaz_red",
                "interfaz",
            ),

            "ookla_server_id": valor(
                row,
                "ookla_server_id",
            ),

            "ookla_server": valor(
                row,
                "ookla_server",
            ),

            "latencia_ms": latencia,
            "jitter_ms": jitter,
            "perdida_pct": perdida,
            "tes_ms": tes,
            "tees_pct": tees,
            "http_ms": http,

            "ookla_down_mbps": ookla_down,
            "ookla_up_mbps": ookla_up,

            "iperf_down_mbps": iperf_down,
            "iperf_up_mbps": iperf_up,

            "cvb_pct": cvb,
            "cvs_pct": cvs,
        }

        filas_campana.append(fila)
        datos_maestros.append(fila)

    completitud = (
        len(filas_campana)
        / ESPERADAS_24H
        * 100
    )

    intervalos = [
        f["intervalo_desde_anterior_min"]
        for f in filas_campana
        if f["intervalo_desde_anterior_min"]
        is not None
    ]

    resumen_calidad.append({
        "campana_num": numero_campana,
        "campana": perfil["nombre"],
        "ubicacion": perfil.get(
            "ubicacion", ""
        ),
        "plan_descarga_mbps": plan_down,
        "plan_subida_mbps": plan_up,
        "inicio_24h":
            inicio_local.isoformat(),
        "fin_24h":
            fin_local.isoformat(),
        "mediciones_esperadas": ESPERADAS_24H,
        "mediciones_obtenidas":
            len(filas_campana),
        "completitud_pct":
            completitud,
        "faltantes_nominales":
            max(
                0,
                ESPERADAS_24H
                - len(filas_campana)
            ),
        "intervalo_medio_min":
            mean(intervalos)
            if intervalos
            else None,
        "intervalo_maximo_min":
            max(intervalos)
            if intervalos
            else None,
        "saltos_mayores_30min":
            sum(
                1 for x in intervalos
                if x > 30
            ),
    })

    for metrica in metricas.keys():

        valores = [
            fila[metrica]
            for fila in filas_campana
        ]

        est = estadisticas(valores)

        resumen_metricas.append({
            "campana_num": numero_campana,
            "campana": perfil["nombre"],
            "ubicacion":
                perfil.get("ubicacion", ""),
            "metrica": metrica,
            **est,
        })

    archivo_individual = os.path.join(
        SALIDA,
        f"{numero_campana:02d}_"
        f"{nombre_archivo(perfil['nombre'])}.csv"
    )

    if filas_campana:
        with open(
            archivo_individual,
            "w",
            newline="",
            encoding="utf-8-sig",
        ) as f:

            writer = csv.DictWriter(
                f,
                fieldnames=filas_campana[0].keys()
            )

            writer.writeheader()
            writer.writerows(filas_campana)

    print(
        f"{perfil['nombre']}: "
        f"{len(filas_campana)} mediciones | "
        f"{completitud:.1f}%"
    )


# CSV MAESTRO
if datos_maestros:
    with open(
        os.path.join(
            SALIDA,
            "datos_maestros_5_campanas.csv"
        ),
        "w",
        newline="",
        encoding="utf-8-sig",
    ) as f:

        writer = csv.DictWriter(
            f,
            fieldnames=datos_maestros[0].keys()
        )

        writer.writeheader()
        writer.writerows(datos_maestros)


# CALIDAD DE DATOS
with open(
    os.path.join(
        SALIDA,
        "calidad_campanas.csv"
    ),
    "w",
    newline="",
    encoding="utf-8-sig",
) as f:

    writer = csv.DictWriter(
        f,
        fieldnames=resumen_calidad[0].keys()
    )

    writer.writeheader()
    writer.writerows(resumen_calidad)


# ESTADÍSTICAS
with open(
    os.path.join(
        SALIDA,
        "resumen_estadistico.csv"
    ),
    "w",
    newline="",
    encoding="utf-8-sig",
) as f:

    writer = csv.DictWriter(
        f,
        fieldnames=resumen_metricas[0].keys()
    )

    writer.writeheader()
    writer.writerows(resumen_metricas)


print("\n" + "=" * 70)
print("EXPORTACIÓN FINALIZADA")
print("=" * 70)
print(f"Carpeta: {SALIDA}")
print(
    f"Total de mediciones: "
    f"{len(datos_maestros)}"
)
