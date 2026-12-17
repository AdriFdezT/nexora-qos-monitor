from fastapi import FastAPI, HTTPException, Depends, Header
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from influxdb_client_3 import InfluxDBClient3
from typing import Optional
from uuid import uuid4
from datetime import datetime, timezone, timedelta
from statistics import mean, median
from math import isfinite
from zoneinfo import ZoneInfo
from pathlib import Path
import os
import json
import secrets
import uvicorn

app = FastAPI(
    title="API Nexora",
    description="Plataforma de observabilidad y calidad de conectividad",
    version="1.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

INFLUX_HOST = os.getenv("INFLUX_HOST", "http://localhost:8181")
INFLUX_DATABASE = "sonda_att"
INFLUX_TOKEN = os.getenv("INFLUXDB3_AUTH_TOKEN")

client = InfluxDBClient3(
    host=INFLUX_HOST,
    token=INFLUX_TOKEN,
    database=INFLUX_DATABASE
)

# Usuarios del prototipo: se habilitan solo si se configura una contraseña.
USERS = {}
for username, variable, role, nombre in (
    ("admin", "NEXORA_ADMIN_PASSWORD", "admin", "Administrador"),
    ("usuario", "NEXORA_USER_PASSWORD", "user", "Usuario"),
):
    password = os.getenv(variable)
    if password:
        USERS[username] = {"password": password, "role": role, "nombre": nombre}

ACTIVE_TOKENS = {}

CONFIG_DIR = Path("config")
PARAMETROS_CUMPLIMIENTO_FILE = CONFIG_DIR / "parametros_cumplimiento.json"
SONDA_PLAN_FILE = CONFIG_DIR / "sonda_plan.json"
HEARTBEATS_FILE = CONFIG_DIR / "heartbeats.json"
SONDAS_FILE = CONFIG_DIR / "sondas.json"
PERFILES_FILE = CONFIG_DIR / "perfiles_medicion.json"

# Parámetros normativos fijos alineados a la RAR ATT-DJ-RAR-TL LP 700/2025.
# Perfil aplicado: Acceso Alámbrico Fijo (AAF), clase 3AAF.
# CVB/CVS se calculan como porcentaje respecto a la velocidad ofertada.
PARAMETROS_CUMPLIMIENTO_DEFAULT = {
    "normativa": "RAR ATT-DJ-RAR-TL LP 700/2025",
    "categoriaServicio": "AAF",
    "claseServicio": "3AAF",
    "periodoAplicacion": "Tercer año en adelante",
    "latenciaMaximaMs": 150,
    "jitterMaximoMs": 50,
    "perdidaMaximaPct": 0.5,
    "tesMaximoMs": 200,
    "teesMinimoPct": 97,
    "cvbMinimoPct": 70,
    "cvsMinimoPct": 40,
    "pscMaximoPct": 2,
    "frecuenciaMedicionMin": 20
}

SONDA_PLAN_DEFAULT = {
    "sonda": "raspi01",
    "proveedor": "desconocido",
    "ubicacion": "laboratorio",
    "direccionReferencia": "",
    "tipoConexion": "Fibra óptica",
    "planDescargaMbps": 100,
    "planSubidaMbps": 20,
    "frecuenciaMedicionMin": 20,
    "observaciones": ""
}

SONDAS_DEFAULT = [
    {
        "id": "raspi01",
        "nombre": "Sonda Raspberry Pi 01",
        "proveedor": "desconocido",
        "ubicacion": "laboratorio",
        "direccionReferencia": "",
        "tipoConexion": "Fibra óptica",
        "planDescargaMbps": 100,
        "planSubidaMbps": 20,
        "estadoRegistro": "registrada",
        "observaciones": "Sonda principal del sistema."
    }
]


class LoginRequest(BaseModel):
    username: str
    password: str


class LoginResponse(BaseModel):
    ok: bool
    message: str
    token: str
    user: dict


class ParametrosCumplimiento(BaseModel):
    latenciaMaximaMs: float = 100
    jitterMaximoMs: float = 30
    perdidaMaximaPct: float = 1
    descargaMinimaMbps: float = 80
    subidaMinimaMbps: float = 20
    umbralBuenoPct: float = 80
    umbralRegularPct: float = 50


class SondaPlan(BaseModel):
    sonda: str = "raspi01"
    proveedor: str = "desconocido"
    ubicacion: str = "laboratorio"
    direccionReferencia: Optional[str] = ""
    tipoConexion: Optional[str] = "Fibra óptica"
    planDescargaMbps: float = 100
    planSubidaMbps: float = 20
    frecuenciaMedicionMin: int = 20
    observaciones: Optional[str] = ""


class SondaRegistro(BaseModel):
    id: str
    nombre: Optional[str] = ""
    proveedor: Optional[str] = "desconocido"
    ubicacion: Optional[str] = "sin ubicación"
    direccionReferencia: Optional[str] = ""
    tipoConexion: Optional[str] = "No definido"
    planDescargaMbps: float = 0
    planSubidaMbps: float = 0
    estadoRegistro: Optional[str] = "registrada"
    observaciones: Optional[str] = ""


class PerfilMedicionRequest(BaseModel):
    nombre: str
    responsable: Optional[str] = ""
    sonda: str = "raspi01"
    ubicacion: str = ""
    direccionReferencia: Optional[str] = ""
    planDescargaMbps: float = 0
    planSubidaMbps: float = 0
    tecnologiaAcceso: Optional[str] = "No definido"
    observaciones: Optional[str] = ""
    activar: bool = True


class PerfilMedicionUpdate(BaseModel):
    nombre: str
    responsable: Optional[str] = ""
    sonda: str = "raspi01"
    ubicacion: str = ""
    direccionReferencia: Optional[str] = ""
    planDescargaMbps: float = 0
    planSubidaMbps: float = 0
    tecnologiaAcceso: Optional[str] = "No definido"
    observaciones: Optional[str] = ""


class HeartbeatRequest(BaseModel):
    sonda: str = "raspi01"
    estado: str = "online"
    mensaje: Optional[str] = ""
    ip_local: Optional[str] = ""
    tipo_conexion_sonda: Optional[str] = ""
    interfaz_red: Optional[str] = ""
    frecuencia_medicion_min: Optional[int] = None
    ultima_ejecucion_utc: Optional[str] = None
    proxima_medicion_utc: Optional[str] = None


def leer_json(path: Path, defecto):
    try:
        if not path.exists():
            return defecto

        with open(path, "r", encoding="utf-8") as archivo:
            datos = json.load(archivo)

        if isinstance(defecto, dict) and isinstance(datos, dict):
            return {**defecto, **datos}

        return datos

    except Exception:
        return defecto


def guardar_json(path: Path, datos):
    CONFIG_DIR.mkdir(exist_ok=True)

    with open(path, "w", encoding="utf-8") as archivo:
        json.dump(datos, archivo, indent=2, ensure_ascii=False)


def valor(row, *campos, defecto=0):
    for campo in campos:
        dato = row.get(campo)
        if dato is not None:
            return dato
    return defecto


def numero_o_none(row, *campos):
    dato = valor(row, *campos, defecto=None)
    if dato is None or dato == "":
        return None
    try:
        return round(float(dato), 2)
    except (TypeError, ValueError):
        return None


def proveedores_detectados_en_filas(rows):
    proveedores = []
    for row in rows:
        proveedor = valor(
            row,
            "proveedor_detectado",
            "ookla_isp",
            defecto=None,
        )
        if proveedor:
            proveedor = str(proveedor).strip()
            if proveedor and proveedor not in proveedores:
                proveedores.append(proveedor)
    return proveedores


def convertir_hora_bolivia(timestamp, formato="%Y-%m-%d %H:%M:%S"):
    if not timestamp:
        return ""

    try:
        if isinstance(timestamp, datetime):
            fecha = timestamp
        else:
            texto = str(timestamp).replace("Z", "+00:00")
            fecha = datetime.fromisoformat(texto)

        if fecha.tzinfo is None:
            fecha = fecha.replace(tzinfo=timezone.utc)

        fecha_bolivia = fecha.astimezone(ZoneInfo("America/La_Paz"))
        return fecha_bolivia.strftime(formato)

    except Exception:
        return str(timestamp)


def verificar_password(password_recibido: str, password_guardado: str) -> bool:
    return secrets.compare_digest(password_recibido, password_guardado)


def obtener_token_desde_header(authorization: Optional[str]) -> str:
    if not authorization:
        raise HTTPException(
            status_code=401,
            detail="No se envió token de autorización"
        )

    partes = authorization.split()

    if len(partes) != 2 or partes[0].lower() != "bearer":
        raise HTTPException(
            status_code=401,
            detail="Formato de token inválido. Usa: Bearer TOKEN"
        )

    return partes[1]


def usuario_actual(authorization: Optional[str] = Header(None)):
    token = obtener_token_desde_header(authorization)
    user_session = ACTIVE_TOKENS.get(token)

    if not user_session:
        raise HTTPException(
            status_code=401,
            detail="Sesión inválida o expirada"
        )

    return user_session


def requiere_admin(user=Depends(usuario_actual)):
    if user.get("role") != "admin":
        raise HTTPException(
            status_code=403,
            detail="No tienes permisos de administrador"
        )

    return user


def listar_sondas_guardadas():
    sondas = leer_json(SONDAS_FILE, SONDAS_DEFAULT)

    if not isinstance(sondas, list):
        sondas = SONDAS_DEFAULT

    return sondas


def guardar_sondas(sondas):
    guardar_json(SONDAS_FILE, sondas)


def buscar_sonda(sonda_id: str):
    sondas = listar_sondas_guardadas()

    for sonda in sondas:
        if sonda.get("id") == sonda_id:
            return sonda

    return None


def listar_perfiles_guardados():
    perfiles = leer_json(PERFILES_FILE, [])
    if not isinstance(perfiles, list):
        return []
    return perfiles


def guardar_perfiles(perfiles):
    guardar_json(PERFILES_FILE, perfiles)


def buscar_perfil(perfil_id: str):
    for perfil in listar_perfiles_guardados():
        if perfil.get("id") == perfil_id:
            return perfil
    return None


def obtener_perfil_activo_por_sonda(sonda_id: str):
    perfiles = listar_perfiles_guardados()

    activos = [
        perfil
        for perfil in perfiles
        if perfil.get("sonda") == sonda_id and perfil.get("activo") is True
    ]

    if not activos:
        return None

    activos.sort(
        key=lambda perfil: perfil.get("fechaInicioUtc") or "",
        reverse=True
    )
    return activos[0]


def cerrar_perfiles_activos(sonda_id: str, fecha_fin_utc: str, excluir_id: Optional[str] = None):
    perfiles = listar_perfiles_guardados()
    hubo_cambios = False

    for perfil in perfiles:
        if (
            perfil.get("sonda") == sonda_id
            and perfil.get("activo") is True
            and perfil.get("id") != excluir_id
        ):
            perfil["activo"] = False
            perfil["estado"] = "Finalizado"
            perfil["fechaFinUtc"] = fecha_fin_utc
            hubo_cambios = True

    if hubo_cambios:
        guardar_perfiles(perfiles)

    return perfiles


def sql_literal(valor_texto: str) -> str:
    return str(valor_texto).replace("'", "''")


def construir_condiciones_perfil(perfil):
    sonda_id = sql_literal(perfil.get("sonda", ""))
    condiciones = [f"(dispositivo = '{sonda_id}' OR host = '{sonda_id}')"]

    fecha_inicio = perfil.get("fechaInicioUtc")
    fecha_fin = perfil.get("fechaFinUtc")

    # Un perfil preparado todavía no tiene una ventana de medición.
    if not fecha_inicio:
        condiciones.append("1 = 0")
    else:
        condiciones.append(
            f"time >= timestamp '{sql_literal(fecha_inicio)}'"
        )

    if fecha_fin:
        condiciones.append(
            f"time <= timestamp '{sql_literal(fecha_fin)}'"
        )

    return " AND ".join(condiciones)


def fecha_utc(valor_fecha):
    """Convierte datetime o texto ISO a datetime UTC con zona horaria."""
    if valor_fecha is None or valor_fecha == "":
        return None

    try:
        if isinstance(valor_fecha, datetime):
            fecha = valor_fecha
        else:
            fecha = datetime.fromisoformat(str(valor_fecha).replace("Z", "+00:00"))

        if fecha.tzinfo is None:
            fecha = fecha.replace(tzinfo=timezone.utc)

        return fecha.astimezone(timezone.utc)
    except Exception:
        return None


def filtrar_filas_por_perfil(rows, perfil):
    """
    Filtra mediciones por la ventana exacta del perfil en Python.
    Evita depender de la interpretación de literales TIMESTAMP del motor SQL.
    """
    if not perfil:
        return rows

    inicio = fecha_utc(perfil.get("fechaInicioUtc"))
    fin = fecha_utc(perfil.get("fechaFinUtc"))

    if inicio is None:
        return []

    resultado = []

    for row in rows:
        tiempo = fecha_utc(row.get("time"))
        if tiempo is None:
            continue
        if tiempo < inicio:
            continue
        if fin is not None and tiempo > fin:
            continue
        resultado.append(row)

    return resultado


def convertir_fila_historico(row, sonda_defecto="raspi01"):
    tiempo = valor(row, "time", defecto="")

    return {
        "timestamp": str(tiempo),
        "fecha": convertir_hora_bolivia(tiempo, "%Y-%m-%d"),
        "hora": convertir_hora_bolivia(tiempo, "%H:%M:%S"),
        "sonda": valor(row, "dispositivo", "host", defecto=sonda_defecto),
        "proveedor": valor(row, "proveedor_detectado", "ookla_isp", defecto="desconocido"),
        "proveedor_reconocido": valor(row, "proveedor_reconocido", defecto=None),
        "interfaz": valor(row, "interfaz_medicion", defecto=""),
        "tipo_conexion": valor(row, "tipo_conexion_medicion", defecto=""),
        "ip_publica": valor(row, "ip_publica", defecto=""),
        "ookla_server_id": valor(row, "ookla_server_id", defecto=""),
        "ookla_server_name": valor(row, "ookla_server_name", defecto=""),
        "latencia": numero_o_none(row, "latencia_promedio_ms", "latency_ms"),
        "jitter": numero_o_none(row, "jitter_ms"),
        "perdida": numero_o_none(row, "perdida_porcentaje", "packet_loss"),
        "tes": numero_o_none(row, "tes_ms"),
        "tees": numero_o_none(row, "tees_pct"),
        "descarga": numero_o_none(row, "vb_mbps", "download_mbps"),
        "subida": numero_o_none(row, "vs_mbps", "upload_mbps"),
        "ookla_descarga": numero_o_none(row, "ookla_vb_mbps", "vb_mbps"),
        "ookla_subida": numero_o_none(row, "ookla_vs_mbps", "vs_mbps"),
        "iperf_descarga": numero_o_none(row, "iperf_vb_mbps"),
        "iperf_subida": numero_o_none(row, "iperf_vs_mbps"),
    }


def consultar_ultima_medicion_por_sonda(sonda_id: str):
    sonda_sql = sql_literal(sonda_id)
    query = f"""
    SELECT *
    FROM red_qos
    WHERE dispositivo = '{sonda_sql}' OR host = '{sonda_sql}'
    ORDER BY time DESC
    LIMIT 1
    """

    try:
        table = client.query(query=query)
        rows = table.to_pylist()
    except Exception:
        return None

    if not rows:
        return None

    row = rows[0]
    tiempo = valor(row, "time", defecto="")

    return {
        "ultima_medicion": convertir_hora_bolivia(tiempo),
        "proveedor": valor(row, "proveedor_detectado", "ookla_isp", defecto="desconocido"),
        "proveedor_reconocido": valor(row, "proveedor_reconocido", defecto=None),
        "interfaz_medicion": valor(row, "interfaz_medicion", defecto=""),
        "tipo_conexion_medicion": valor(row, "tipo_conexion_medicion", defecto=""),
        "ip_publica": valor(row, "ip_publica", defecto=""),
        "asn": valor(row, "asn", defecto=""),
        "ookla_server_id": valor(row, "ookla_server_id", defecto=""),
        "ookla_server_name": valor(row, "ookla_server_name", defecto=""),
        "latencia_ms": numero_o_none(row, "latencia_promedio_ms", "latency_ms"),
        "jitter_ms": numero_o_none(row, "jitter_ms"),
        "perdida_paquetes": numero_o_none(row, "perdida_porcentaje", "packet_loss"),
        "tes_ms": numero_o_none(row, "tes_ms"),
        "tees_pct": numero_o_none(row, "tees_pct"),
        "descarga_mbps": numero_o_none(row, "vb_mbps", "download_mbps"),
        "subida_mbps": numero_o_none(row, "vs_mbps", "upload_mbps"),
        "ookla_descarga_mbps": numero_o_none(row, "ookla_vb_mbps", "vb_mbps"),
        "ookla_subida_mbps": numero_o_none(row, "ookla_vs_mbps", "vs_mbps"),
        "iperf_descarga_mbps": numero_o_none(row, "iperf_vb_mbps"),
        "iperf_subida_mbps": numero_o_none(row, "iperf_vs_mbps"),
    }


def calcular_estado_sonda_por_heartbeat(sonda_id: str):
    ahora = datetime.now(timezone.utc)

    frecuencia_min = PARAMETROS_CUMPLIMIENTO_DEFAULT.get(
        "frecuenciaMedicionMin", 20
    )
    limite_inactividad = max(45, frecuencia_min * 2.5)

    senales = []

    # 1. Heartbeat explícito, si existe
    heartbeats = leer_json(HEARTBEATS_FILE, {})
    datos_heartbeat = heartbeats.get(sonda_id)

    if datos_heartbeat and datos_heartbeat.get("ultima_senal_utc"):
        try:
            fecha_heartbeat = datetime.fromisoformat(
                datos_heartbeat["ultima_senal_utc"].replace("Z", "+00:00")
            )

            if fecha_heartbeat.tzinfo is None:
                fecha_heartbeat = fecha_heartbeat.replace(tzinfo=timezone.utc)

            senales.append(("heartbeat", fecha_heartbeat))
        except Exception:
            pass

    # 2. Última medición real almacenada en InfluxDB
    query = f"""
    SELECT *
    FROM red_qos
    WHERE dispositivo = '{sonda_id}' OR host = '{sonda_id}'
    ORDER BY time DESC
    LIMIT 1
    """

    try:
        table = client.query(query=query)
        rows = table.to_pylist()

        if rows:
            tiempo = rows[0].get("time")

            if isinstance(tiempo, datetime):
                fecha_medicion = tiempo
            else:
                fecha_medicion = datetime.fromisoformat(
                    str(tiempo).replace("Z", "+00:00")
                )

            if fecha_medicion.tzinfo is None:
                fecha_medicion = fecha_medicion.replace(tzinfo=timezone.utc)

            senales.append(("medicion", fecha_medicion))

    except Exception:
        pass

    if not senales:
        return {
            "activa": False,
            "estado": "Sin señal",
            "mensaje": "No se recibió heartbeat ni medición reciente.",
            "ultima_senal": None,
            "minutos_desde_ultima_senal": None,
            "limite_inactividad_min": round(limite_inactividad, 1)
        }

    # Usamos la señal más reciente, sea heartbeat o medición
    fuente, ultima = max(senales, key=lambda item: item[1])

    diferencia_minutos = (ahora - ultima).total_seconds() / 60
    diferencia_minutos = max(0, diferencia_minutos)

    activa = diferencia_minutos <= limite_inactividad

    ultima_bolivia = ultima.astimezone(
        ZoneInfo("America/La_Paz")
    ).strftime("%Y-%m-%d %H:%M:%S")

    return {
        "activa": activa,
        "estado": "Activa" if activa else "Inactiva",
        "mensaje": (
            f"Última señal recibida hace {round(diferencia_minutos, 1)} minutos "
            f"mediante {fuente}."
            if activa
            else
            f"No se reciben señales recientes. Última señal hace "
            f"{round(diferencia_minutos, 1)} minutos."
        ),
        "ultima_senal": ultima_bolivia,
        "minutos_desde_ultima_senal": round(diferencia_minutos, 1),
        "limite_inactividad_min": round(limite_inactividad, 1),
        "fuente": fuente
    }

@app.get("/")
def inicio():
    return {
        "mensaje": "API Nexora funcionando correctamente",
        "estado": "online"
    }


@app.post("/auth/login", response_model=LoginResponse)
def login(datos: LoginRequest):
    username = datos.username
    password = datos.password

    user = USERS.get(username)

    if not user or not verificar_password(password, user["password"]):
        raise HTTPException(
            status_code=401,
            detail="Usuario o contraseña incorrectos"
        )

    token = str(uuid4())

    ACTIVE_TOKENS[token] = {
        "username": username,
        "nombre": user["nombre"],
        "role": user["role"]
    }

    return {
        "ok": True,
        "message": "Inicio de sesión correcto",
        "token": token,
        "user": {
            "username": username,
            "nombre": user["nombre"],
            "role": user["role"]
        }
    }


@app.get("/auth/me")
def obtener_mi_usuario(user=Depends(usuario_actual)):
    return {
        "ok": True,
        "user": user
    }


@app.post("/auth/logout")
def logout(authorization: Optional[str] = Header(None)):
    token = obtener_token_desde_header(authorization)

    if token in ACTIVE_TOKENS:
        del ACTIVE_TOKENS[token]

    return {
        "ok": True,
        "message": "Sesión cerrada correctamente"
    }


@app.get("/admin/usuarios")
def listar_usuarios_admin(user=Depends(requiere_admin)):
    usuarios = []

    for username, data in USERS.items():
        usuarios.append({
            "username": username,
            "nombre": data["nombre"],
            "role": data["role"]
        })

    return {
        "ok": True,
        "message": "Usuarios del sistema",
        "usuarios": usuarios
    }


@app.get("/admin/configuracion")
def configuracion_admin(user=Depends(requiere_admin)):
    return {
        "ok": True,
        "message": "Configuración administrativa del sistema",
        "configuracion": {
            "sistema": "Nexora",
            "base_datos": INFLUX_DATABASE,
            "host_influx": INFLUX_HOST,
            "intervalo_medicion": "20 minutos según RAR 700/2025",
            "modo": "monitoreo"
        }
    }


@app.get("/configuracion/parametros-cumplimiento")
def obtener_parametros_cumplimiento(user=Depends(usuario_actual)):
    # Los umbrales son normativos y no dependen de configuración del usuario.
    return PARAMETROS_CUMPLIMIENTO_DEFAULT


@app.put("/configuracion/parametros-cumplimiento")
def guardar_parametros_cumplimiento(
    datos: ParametrosCumplimiento,
    user=Depends(requiere_admin)
):
    return {
        "ok": True,
        "message": "Los umbrales de evaluación son fijos según la RAR 700/2025 y no fueron modificados.",
        "parametros": PARAMETROS_CUMPLIMIENTO_DEFAULT
    }


@app.get("/configuracion/sonda-plan")
def obtener_sonda_plan(user=Depends(usuario_actual)):
    plan = leer_json(
        SONDA_PLAN_FILE,
        SONDA_PLAN_DEFAULT
    )

    # Compatibilidad con configuraciones antiguas que todavía tenían
    # el campo servidorPrueba / 192.168.1.30.
    plan.pop("servidorPrueba", None)
    return plan


@app.put("/configuracion/sonda-plan")
def guardar_sonda_plan(
    datos: SondaPlan,
    user=Depends(requiere_admin)
):
    plan = datos.model_dump()
    plan.pop("servidorPrueba", None)

    # La frecuencia de medición queda fijada a 20 minutos para alinearse a la RAR 700/2025.
    plan["frecuenciaMedicionMin"] = 20

    guardar_json(SONDA_PLAN_FILE, plan)

    return {
        "ok": True,
        "message": "Configuración de sonda y plan guardada correctamente",
        "configuracion": plan
    }


@app.get("/sondas")
def listar_sondas(user=Depends(usuario_actual)):
    sondas = listar_sondas_guardadas()
    resultado = []

    for sonda in sondas:
        sonda_id = sonda.get("id")
        estado = calcular_estado_sonda_por_heartbeat(sonda_id)
        ultima_medicion = consultar_ultima_medicion_por_sonda(sonda_id)

        perfil_activo = obtener_perfil_activo_por_sonda(sonda_id)

        resultado.append({
            **sonda,
            "estadoConexion": estado,
            "ultimaMedicion": ultima_medicion,
            "tieneMediciones": ultima_medicion is not None,
            "perfilActivo": perfil_activo
        })

    return {
        "ok": True,
        "sondas": resultado
    }


@app.post("/sondas")
def registrar_sonda(datos: SondaRegistro, user=Depends(requiere_admin)):
    sondas = listar_sondas_guardadas()
    sonda_id = datos.id.strip()

    if not sonda_id:
        raise HTTPException(
            status_code=400,
            detail="El ID de la sonda no puede estar vacío."
        )

    for sonda in sondas:
        if sonda.get("id") == sonda_id:
            raise HTTPException(
                status_code=409,
                detail="Ya existe una sonda registrada con ese ID."
            )

    nueva_sonda = datos.model_dump()
    nueva_sonda["id"] = sonda_id

    if not nueva_sonda.get("nombre"):
        nueva_sonda["nombre"] = sonda_id

    sondas.append(nueva_sonda)
    guardar_sondas(sondas)

    return {
        "ok": True,
        "message": "Sonda registrada correctamente",
        "sonda": nueva_sonda
    }


@app.put("/sondas/{sonda_id}")
def actualizar_sonda(
    sonda_id: str,
    datos: SondaRegistro,
    user=Depends(requiere_admin)
):
    sondas = listar_sondas_guardadas()
    encontrada = False
    actualizada = datos.model_dump()
    actualizada["id"] = sonda_id

    for index, sonda in enumerate(sondas):
        if sonda.get("id") == sonda_id:
            sondas[index] = actualizada
            encontrada = True
            break

    if not encontrada:
        raise HTTPException(
            status_code=404,
            detail="Sonda no encontrada."
        )

    guardar_sondas(sondas)

    return {
        "ok": True,
        "message": "Sonda actualizada correctamente",
        "sonda": actualizada
    }


@app.delete("/sondas/{sonda_id}")
def eliminar_sonda(sonda_id: str, user=Depends(requiere_admin)):
    sondas = listar_sondas_guardadas()
    nuevas_sondas = [sonda for sonda in sondas if sonda.get("id") != sonda_id]

    if len(nuevas_sondas) == len(sondas):
        raise HTTPException(
            status_code=404,
            detail="Sonda no encontrada."
        )

    guardar_sondas(nuevas_sondas)

    return {
        "ok": True,
        "message": "Sonda eliminada correctamente"
    }


@app.get("/perfiles")
def listar_perfiles(
    sonda: Optional[str] = None,
    user=Depends(usuario_actual)
):
    perfiles = listar_perfiles_guardados()

    if sonda:
        perfiles = [
            perfil
            for perfil in perfiles
            if perfil.get("sonda") == sonda
        ]

    perfiles = sorted(
        perfiles,
        key=lambda perfil: (
            not bool(perfil.get("activo")),
            perfil.get("fechaInicioUtc") or perfil.get("fechaCreacionUtc") or ""
        )
    )

    return {
        "ok": True,
        "perfiles": perfiles
    }


@app.get("/perfiles/activo/{sonda_id}")
def obtener_perfil_activo(sonda_id: str, user=Depends(usuario_actual)):
    perfil = obtener_perfil_activo_por_sonda(sonda_id)

    return {
        "ok": True,
        "sonda": sonda_id,
        "perfil": perfil
    }


@app.get("/perfiles/{perfil_id}")
def obtener_perfil(perfil_id: str, user=Depends(usuario_actual)):
    perfil = buscar_perfil(perfil_id)

    if not perfil:
        raise HTTPException(
            status_code=404,
            detail="Perfil de medición no encontrado."
        )

    return {
        "ok": True,
        "perfil": perfil
    }


@app.post("/perfiles")
def crear_perfil(
    datos: PerfilMedicionRequest,
    user=Depends(requiere_admin)
):
    if not buscar_sonda(datos.sonda):
        raise HTTPException(
            status_code=404,
            detail="La sonda seleccionada no está registrada."
        )

    nombre = datos.nombre.strip()
    if not nombre:
        raise HTTPException(
            status_code=400,
            detail="El nombre del perfil no puede estar vacío."
        )

    if datos.planDescargaMbps < 0 or datos.planSubidaMbps < 0:
        raise HTTPException(
            status_code=400,
            detail="Las velocidades del plan no pueden ser negativas."
        )

    ahora = datetime.now(timezone.utc).isoformat()
    perfiles = listar_perfiles_guardados()

    perfil = {
        "id": f"perfil_{uuid4().hex[:10]}",
        "nombre": nombre,
        "responsable": (datos.responsable or "").strip(),
        "sonda": datos.sonda.strip(),
        "ubicacion": datos.ubicacion.strip(),
        "direccionReferencia": (datos.direccionReferencia or "").strip(),
        "planDescargaMbps": float(datos.planDescargaMbps),
        "planSubidaMbps": float(datos.planSubidaMbps),
        "tecnologiaAcceso": (datos.tecnologiaAcceso or "No definido").strip(),
        "observaciones": (datos.observaciones or "").strip(),
        "activo": bool(datos.activar),
        "estado": "Activo" if datos.activar else "Preparado",
        "fechaCreacionUtc": ahora,
        "fechaInicioUtc": ahora if datos.activar else None,
        "fechaFinUtc": None,
        "creadoPor": user.get("username", "desconocido")
    }

    if datos.activar:
        for existente in perfiles:
            if (
                existente.get("sonda") == perfil["sonda"]
                and existente.get("activo") is True
            ):
                existente["activo"] = False
                existente["estado"] = "Finalizado"
                existente["fechaFinUtc"] = ahora

    perfiles.append(perfil)
    guardar_perfiles(perfiles)

    return {
        "ok": True,
        "message": (
            "Perfil creado y activado correctamente."
            if datos.activar
            else "Perfil creado correctamente."
        ),
        "perfil": perfil
    }


@app.put("/perfiles/{perfil_id}")
def actualizar_perfil(
    perfil_id: str,
    datos: PerfilMedicionUpdate,
    user=Depends(requiere_admin)
):
    perfiles = listar_perfiles_guardados()
    indice = next(
        (
            i
            for i, perfil in enumerate(perfiles)
            if perfil.get("id") == perfil_id
        ),
        None
    )

    if indice is None:
        raise HTTPException(
            status_code=404,
            detail="Perfil de medición no encontrado."
        )

    if not buscar_sonda(datos.sonda):
        raise HTTPException(
            status_code=404,
            detail="La sonda seleccionada no está registrada."
        )

    anterior = perfiles[indice]

    if anterior.get("activo") and datos.sonda != anterior.get("sonda"):
        raise HTTPException(
            status_code=409,
            detail="Finaliza el perfil antes de cambiar la sonda asignada."
        )

    actualizado = {
        **anterior,
        "nombre": datos.nombre.strip(),
        "responsable": (datos.responsable or "").strip(),
        "sonda": datos.sonda.strip(),
        "ubicacion": datos.ubicacion.strip(),
        "direccionReferencia": (datos.direccionReferencia or "").strip(),
        "planDescargaMbps": float(datos.planDescargaMbps),
        "planSubidaMbps": float(datos.planSubidaMbps),
        "tecnologiaAcceso": (datos.tecnologiaAcceso or "No definido").strip(),
        "observaciones": (datos.observaciones or "").strip(),
        "actualizadoUtc": datetime.now(timezone.utc).isoformat(),
        "actualizadoPor": user.get("username", "desconocido")
    }

    perfiles[indice] = actualizado
    guardar_perfiles(perfiles)

    return {
        "ok": True,
        "message": "Perfil actualizado correctamente.",
        "perfil": actualizado
    }


@app.post("/perfiles/{perfil_id}/activar")
def activar_perfil(perfil_id: str, user=Depends(requiere_admin)):
    perfiles = listar_perfiles_guardados()
    indice = next(
        (
            i
            for i, perfil in enumerate(perfiles)
            if perfil.get("id") == perfil_id
        ),
        None
    )

    if indice is None:
        raise HTTPException(
            status_code=404,
            detail="Perfil de medición no encontrado."
        )

    ahora = datetime.now(timezone.utc).isoformat()
    objetivo = perfiles[indice]

    if objetivo.get("estado") == "Finalizado" or objetivo.get("fechaFinUtc"):
        raise HTTPException(
            status_code=409,
            detail=(
                "Un perfil finalizado conserva su periodo histórico y no puede reactivarse. "
                "Crea un nuevo perfil para una nueva campaña de medición."
            )
        )

    sonda_id = objetivo.get("sonda")

    for i, perfil in enumerate(perfiles):
        if (
            i != indice
            and perfil.get("sonda") == sonda_id
            and perfil.get("activo") is True
        ):
            perfil["activo"] = False
            perfil["estado"] = "Finalizado"
            perfil["fechaFinUtc"] = ahora

    objetivo["activo"] = True
    objetivo["estado"] = "Activo"
    objetivo["fechaInicioUtc"] = ahora
    objetivo["fechaFinUtc"] = None
    objetivo["activadoPor"] = user.get("username", "desconocido")

    perfiles[indice] = objetivo
    guardar_perfiles(perfiles)

    return {
        "ok": True,
        "message": "Perfil activado correctamente.",
        "perfil": objetivo
    }


@app.post("/perfiles/{perfil_id}/finalizar")
def finalizar_perfil(perfil_id: str, user=Depends(requiere_admin)):
    perfiles = listar_perfiles_guardados()
    indice = next(
        (
            i
            for i, perfil in enumerate(perfiles)
            if perfil.get("id") == perfil_id
        ),
        None
    )

    if indice is None:
        raise HTTPException(
            status_code=404,
            detail="Perfil de medición no encontrado."
        )

    perfil = perfiles[indice]

    if not perfil.get("activo"):
        raise HTTPException(
            status_code=409,
            detail="El perfil no está activo."
        )

    perfil["activo"] = False
    perfil["estado"] = "Finalizado"
    perfil["fechaFinUtc"] = datetime.now(timezone.utc).isoformat()
    perfil["finalizadoPor"] = user.get("username", "desconocido")

    perfiles[indice] = perfil
    guardar_perfiles(perfiles)

    return {
        "ok": True,
        "message": "Perfil finalizado correctamente.",
        "perfil": perfil
    }


# Consulta temporal independiente del dashboard (intervalo semiabierto [inicio, fin)).
def validar_intervalo(inicio, fin):
    try:
        a = datetime.fromisoformat(str(inicio).replace("Z", "+00:00"))
        b = datetime.fromisoformat(str(fin).replace("Z", "+00:00"))
        if a.tzinfo is None or b.tzinfo is None:
            raise ValueError()
        a, b = a.astimezone(timezone.utc), b.astimezone(timezone.utc)
        if not timedelta(0) < b - a <= timedelta(days=7):
            raise ValueError()
        return a, b
    except (ValueError, TypeError, OverflowError):
        raise HTTPException(status_code=400, detail="Selecciona un intervalo válido de hasta siete días con zona horaria.")


def filas_intervalo(sonda_id, inicio, fin, perfil=None):
    if perfil:
        a = fecha_utc(perfil.get("fechaInicioUtc"))
        b = fecha_utc(perfil.get("fechaFinUtc"))
        if a is None:
            return []
        inicio = max(inicio, a)
        if b is not None:
            fin = min(fin, b)
    if inicio >= fin:
        return []
    sid = sql_literal(sonda_id)
    query = f"""
    SELECT * FROM red_qos
    WHERE (dispositivo = '{sid}' OR host = '{sid}')
      AND time >= timestamp '{inicio.isoformat()}'
      AND time < timestamp '{fin.isoformat()}'
    ORDER BY time ASC LIMIT 1001
    """
    try:
        rows = client.query(query=query).to_pylist()
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error consultando InfluxDB: {e}")
    if len(rows) > 1000:
        raise HTTPException(status_code=422, detail="El intervalo supera 1000 registros; reduce el rango para evitar truncar datos.")
    return [r for r in rows if (t := fecha_utc(r.get("time"))) is not None and inicio <= t < fin]


def numero_finito(v):
    try:
        n = float(v)
        return n if isfinite(n) else None
    except (TypeError, ValueError, OverflowError):
        return None


def fila_intervalo(row, sonda_id, perfil):
    # No atribuir velocidades antiguas a Ookla sin un campo explícito.
    item = convertir_fila_historico(row, sonda_defecto=sonda_id)
    item.pop("ip_publica", None)
    item["timestamp"] = fecha_utc(row.get("time")).isoformat()
    campos = {"latencia": ("latencia_promedio_ms", "latency_ms"), "jitter": ("jitter_ms",),
              "perdida": ("perdida_porcentaje", "packet_loss"), "tes": ("tes_ms",), "tees": ("tees_pct",),
              "descarga": ("vb_mbps", "download_mbps"), "subida": ("vs_mbps", "upload_mbps"),
              "iperf_descarga": ("iperf_vb_mbps",), "iperf_subida": ("iperf_vs_mbps",)}
    for key, aliases in campos.items():
        item[key] = numero_finito(valor(row, *aliases, defecto=None))
    item["ookla_descarga"] = numero_finito(row.get("ookla_vb_mbps"))
    item["ookla_subida"] = numero_finito(row.get("ookla_vs_mbps"))
    item["http"] = numero_finito(valor(row, "http_ms", "tiempo_respuesta_promedio_ms", defecto=None))
    for key, speed, plan in [("cvb", "ookla_descarga", "planDescargaMbps"), ("cvs", "ookla_subida", "planSubidaMbps")]:
        p = numero_finito((perfil or {}).get(plan))
        item[key] = item[speed] / p * 100 if p and p > 0 and item[speed] is not None else None
    return item


@app.get("/metricas/intervalo/{sonda_id}")
def obtener_intervalo(sonda_id: str, inicio: str, fin: str, perfil_id: Optional[str] = None, user=Depends(usuario_actual)):
    a, b = validar_intervalo(inicio, fin)
    perfil = buscar_perfil(perfil_id) if perfil_id else None
    if perfil_id and not perfil:
        raise HTTPException(status_code=404, detail="Perfil no encontrado.")
    if perfil and perfil.get("sonda") != sonda_id:
        raise HTTPException(status_code=409, detail="El perfil no pertenece a la sonda.")
    rows = filas_intervalo(sonda_id, a, b, perfil)
    return {"inicio": a.isoformat(), "fin": b.isoformat(), "total": len(rows),
            "mediciones": [fila_intervalo(r, sonda_id, perfil) for r in rows]}


@app.get("/perfiles/{perfil_id}/metricas/historico")
def obtener_historico_por_perfil(
    perfil_id: str,
    limite: int = 200,
    user=Depends(usuario_actual)
):
    perfil = buscar_perfil(perfil_id)

    if not perfil:
        raise HTTPException(
            status_code=404,
            detail="Perfil de medición no encontrado."
        )

    limite = max(1, min(int(limite), 1000))
    condiciones = construir_condiciones_perfil(perfil)

    query = f"""
    SELECT *
    FROM red_qos
    WHERE {condiciones}
    ORDER BY time DESC
    LIMIT {limite}
    """

    try:
        table = client.query(query=query)
        rows = table.to_pylist()
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Error consultando InfluxDB: {str(e)}"
        )

    resultado = [
        convertir_fila_historico(
            row,
            sonda_defecto=perfil.get("sonda", "raspi01")
        )
        for row in reversed(rows)
    ]

    return {
        "ok": True,
        "perfil": perfil,
        "total": len(resultado),
        "mediciones": resultado
    }


@app.get("/perfiles/{perfil_id}/metricas/resumen")
def obtener_resumen_por_perfil(
    perfil_id: str,
    user=Depends(usuario_actual)
):
    perfil = buscar_perfil(perfil_id)

    if not perfil:
        raise HTTPException(
            status_code=404,
            detail="Perfil de medición no encontrado."
        )

    condiciones = construir_condiciones_perfil(perfil)

    query = f"""
    SELECT *
    FROM red_qos
    WHERE {condiciones}
    ORDER BY time DESC
    LIMIT 1
    """

    try:
        table = client.query(query=query)
        rows = table.to_pylist()
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Error consultando InfluxDB: {str(e)}"
        )

    if not rows:
        return {
            "ok": True,
            "perfil": perfil,
            "medicion": None
        }

    row = rows[0]
    medicion = convertir_fila_historico(
        row,
        sonda_defecto=perfil.get("sonda", "raspi01")
    )

    return {
        "ok": True,
        "perfil": perfil,
        "medicion": medicion
    }


@app.post("/sondas/heartbeat")
def recibir_heartbeat(datos: HeartbeatRequest, user=Depends(usuario_actual)):
    heartbeats = leer_json(HEARTBEATS_FILE, {})

    ahora_utc = datetime.now(timezone.utc)
    ahora_bolivia = ahora_utc.astimezone(ZoneInfo("America/La_Paz"))

    heartbeats[datos.sonda] = {
        "sonda": datos.sonda,
        "estado": datos.estado,
        "mensaje": datos.mensaje,
        "ip_local": datos.ip_local,
        "tipo_conexion_sonda": datos.tipo_conexion_sonda,
        "interfaz_red": datos.interfaz_red,
        "frecuencia_medicion_min": datos.frecuencia_medicion_min,
        "ultima_ejecucion_utc": datos.ultima_ejecucion_utc,
        "proxima_medicion_utc": datos.proxima_medicion_utc,
        "ultima_senal_utc": ahora_utc.isoformat(),
        "ultima_senal_bolivia": ahora_bolivia.strftime("%Y-%m-%d %H:%M:%S"),
        "usuario": user.get("username", "desconocido")
    }

    guardar_json(HEARTBEATS_FILE, heartbeats)

    return {
        "ok": True,
        "message": "Heartbeat recibido correctamente",
        "sonda": datos.sonda,
        "ultima_senal": heartbeats[datos.sonda]["ultima_senal_bolivia"]
    }


@app.get("/sondas/estado/{sonda}")
def obtener_estado_sonda(sonda: str, user=Depends(usuario_actual)):
    estado = calcular_estado_sonda_por_heartbeat(sonda)
    heartbeats = leer_json(HEARTBEATS_FILE, {})
    datos_heartbeat = heartbeats.get(sonda, {})

    return {
        "sonda": sonda,
        **estado,
        "ip_local": datos_heartbeat.get("ip_local", ""),
        "tipo_conexion_sonda": datos_heartbeat.get(
            "tipo_conexion_sonda",
            "Desconocida"
        ),
        "interfaz_red": datos_heartbeat.get("interfaz_red", ""),
        "frecuencia_medicion_min": datos_heartbeat.get("frecuencia_medicion_min"),
        "ultima_ejecucion_utc": datos_heartbeat.get("ultima_ejecucion_utc"),
        "proxima_medicion_utc": datos_heartbeat.get("proxima_medicion_utc")
    }


@app.get("/metricas/resumen")
def obtener_resumen(user=Depends(usuario_actual)):
    query = """
    SELECT *
    FROM red_qos
    ORDER BY time DESC
    LIMIT 1
    """

    try:
        table = client.query(query=query)
        rows = table.to_pylist()
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error consultando InfluxDB: {str(e)}")

    if not rows:
        return {"error": "No hay datos disponibles"}

    row = rows[0]
    tiempo = valor(row, "time", defecto="")

    return {
        "sonda": valor(row, "dispositivo", "host", defecto="raspi01"),
        "proveedor": valor(row, "proveedor_detectado", "ookla_isp", defecto="desconocido"),
        "proveedor_reconocido": valor(row, "proveedor_reconocido", defecto=None),
        "ubicacion": valor(row, "ubicacion", defecto="desconocida"),
        "interfaz_medicion": valor(row, "interfaz_medicion", defecto=""),
        "tipo_conexion_medicion": valor(row, "tipo_conexion_medicion", defecto=""),
        "ip_publica": valor(row, "ip_publica", defecto=""),
        "asn": valor(row, "asn", defecto=""),
        "ookla_server_id": valor(row, "ookla_server_id", defecto=""),
        "ookla_server_name": valor(row, "ookla_server_name", defecto=""),
        "estado": "Activa",
        "ultima_medicion": convertir_hora_bolivia(tiempo),
        "latencia_ms": numero_o_none(row, "latencia_promedio_ms", "latency_ms"),
        "jitter_ms": numero_o_none(row, "jitter_ms"),
        "perdida_paquetes": numero_o_none(row, "perdida_porcentaje", "packet_loss"),
        "tes_ms": numero_o_none(row, "tes_ms"),
        "tees_pct": numero_o_none(row, "tees_pct"),
        "descarga_mbps": numero_o_none(row, "vb_mbps", "download_mbps"),
        "subida_mbps": numero_o_none(row, "vs_mbps", "upload_mbps"),
        "ookla_descarga_mbps": numero_o_none(row, "ookla_vb_mbps", "vb_mbps"),
        "ookla_subida_mbps": numero_o_none(row, "ookla_vs_mbps", "vs_mbps"),
        "iperf_descarga_mbps": numero_o_none(row, "iperf_vb_mbps"),
        "iperf_subida_mbps": numero_o_none(row, "iperf_vs_mbps"),
    }


@app.get("/metricas/resumen/{sonda_id}")
def obtener_resumen_por_sonda(sonda_id: str, user=Depends(usuario_actual)):
    medicion = consultar_ultima_medicion_por_sonda(sonda_id)

    if not medicion:
        return {
            "sonda": sonda_id,
            "error": "No hay datos disponibles para esta sonda."
        }

    sonda = buscar_sonda(sonda_id) or {}
    perfil_activo = obtener_perfil_activo_por_sonda(sonda_id)

    return {
        "sonda": sonda_id,
        "ubicacion": (
            perfil_activo.get("ubicacion")
            if perfil_activo
            else sonda.get("ubicacion", "desconocida")
        ),
        "estado": "Activa",
        "perfilActivo": perfil_activo,
        **medicion
    }


@app.get("/metricas/historico")
def obtener_historico(user=Depends(usuario_actual)):
    query = """
    SELECT *
    FROM red_qos
    ORDER BY time DESC
    LIMIT 20
    """

    try:
        table = client.query(query=query)
        rows = table.to_pylist()
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error consultando InfluxDB: {str(e)}")

    return [
        {**convertir_fila_historico(row), "hora": convertir_hora_bolivia(valor(row, "time", defecto=""), "%H:%M")}
        for row in reversed(rows)
    ]


@app.get("/metricas/historico/{sonda_id}")
def obtener_historico_por_sonda(sonda_id: str, user=Depends(usuario_actual)):
    sonda_sql = sql_literal(sonda_id)
    query = f"""
    SELECT *
    FROM red_qos
    WHERE dispositivo = '{sonda_sql}' OR host = '{sonda_sql}'
    ORDER BY time DESC
    LIMIT 20
    """

    try:
        table = client.query(query=query)
        rows = table.to_pylist()
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error consultando InfluxDB: {str(e)}")

    return [
        {**convertir_fila_historico(row, sonda_defecto=sonda_id), "hora": convertir_hora_bolivia(valor(row, "time", defecto=""), "%H:%M")}
        for row in reversed(rows)
    ]


def construir_comparacion(rows):
    if not rows:
        return {"ultima": None, "historico": []}

    def convertir(row):
        tiempo = valor(row, "time", defecto="")
        od = numero_o_none(row, "ookla_vb_mbps", "vb_mbps")
        ou = numero_o_none(row, "ookla_vs_mbps", "vs_mbps")
        idown = numero_o_none(row, "iperf_vb_mbps")
        iup = numero_o_none(row, "iperf_vs_mbps")

        return {
            "timestamp": str(tiempo),
            "hora": convertir_hora_bolivia(tiempo, "%H:%M"),
            "sonda": valor(row, "dispositivo", "host", defecto="raspi01"),
            "proveedor": valor(row, "proveedor_detectado", "ookla_isp", defecto="desconocido"),
            "interfaz": valor(row, "interfaz_medicion", defecto=""),
            "tipo_conexion": valor(row, "tipo_conexion_medicion", defecto=""),
            "ip_publica": valor(row, "ip_publica", defecto=""),
            "ookla_server_id": valor(row, "ookla_server_id", defecto=""),
            "ookla_server_name": valor(row, "ookla_server_name", defecto=""),
            "iperf_server": valor(row, "iperf_server", defecto=""),
            "ookla_descarga_mbps": od,
            "ookla_subida_mbps": ou,
            "iperf_descarga_mbps": idown,
            "iperf_subida_mbps": iup,
            "diferencia_descarga_mbps": round(od - idown, 2) if od is not None and idown is not None else None,
            "diferencia_subida_mbps": round(ou - iup, 2) if ou is not None and iup is not None else None,
            "reduccion_descarga_pct": round(((od - idown) / od) * 100, 2) if od not in (None, 0) and idown is not None else None,
            "reduccion_subida_pct": round(((ou - iup) / ou) * 100, 2) if ou not in (None, 0) and iup is not None else None,
        }

    return {
        "ultima": convertir(rows[0]),
        "historico": [convertir(row) for row in reversed(rows)],
    }


@app.get("/metricas/comparacion")
def obtener_comparacion(limite: int = 30, user=Depends(usuario_actual)):
    limite = max(1, min(int(limite), 200))
    query = f"""
    SELECT *
    FROM red_qos
    ORDER BY time DESC
    LIMIT {limite}
    """
    try:
        rows = client.query(query=query).to_pylist()
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error consultando InfluxDB: {str(e)}")
    return construir_comparacion(rows)


@app.get("/metricas/comparacion/{sonda_id}")
def obtener_comparacion_por_sonda(sonda_id: str, limite: int = 30, user=Depends(usuario_actual)):
    limite = max(1, min(int(limite), 200))
    sonda_sql = sql_literal(sonda_id)
    query = f"""
    SELECT *
    FROM red_qos
    WHERE dispositivo = '{sonda_sql}' OR host = '{sonda_sql}'
    ORDER BY time DESC
    LIMIT {limite}
    """
    try:
        rows = client.query(query=query).to_pylist()
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error consultando InfluxDB: {str(e)}")
    return construir_comparacion(rows)


# ==================================================
# REPORTES DIARIOS SIN PROMEDIOS
# ==================================================

def calcular_minimo(lista):
    valores = [v for v in lista if v is not None]
    if not valores:
        return None
    return round(min(valores), 2)


def calcular_maximo(lista):
    valores = [v for v in lista if v is not None]
    if not valores:
        return None
    return round(max(valores), 2)


def porcentaje_cumplimiento(valor_medido, valor_contratado):
    try:
        valor_medido = float(valor_medido)
        valor_contratado = float(valor_contratado)
        if valor_contratado <= 0:
            return None
        return round((valor_medido / valor_contratado) * 100, 1)
    except Exception:
        return None


def calcular_estado_cvb(porcentaje):
    if porcentaje is None:
        return "Sin datos"
    return "Cumple" if porcentaje >= PARAMETROS_CUMPLIMIENTO_DEFAULT["cvbMinimoPct"] else "No cumple"


def calcular_estado_cvs(porcentaje):
    if porcentaje is None:
        return "Sin datos"
    return "Cumple" if porcentaje >= PARAMETROS_CUMPLIMIENTO_DEFAULT["cvsMinimoPct"] else "No cumple"


def cumple_maximo(valor_medido, umbral):
    if valor_medido is None:
        return "Sin datos"
    return "Cumple" if float(valor_medido) <= float(umbral) else "No cumple"


def cumple_minimo(valor_medido, umbral):
    if valor_medido is None:
        return "Sin datos"
    return "Cumple" if float(valor_medido) >= float(umbral) else "No cumple"


def generar_conclusion_diaria_sin_promedios(
    sonda_id,
    proveedor,
    plan_descarga,
    plan_subida,
    minimos,
    maximos,
    cumplimiento_descarga_max,
    cumplimiento_subida_max,
    estado_general,
    total_mediciones
):
    if total_mediciones == 0:
        return (
            f"No se registraron mediciones para la sonda {sonda_id} en la fecha seleccionada. "
            "No es posible emitir una conclusión técnica diaria."
        )

    return (
        f"Durante el día analizado se registraron {total_mediciones} mediciones para la sonda {sonda_id}, "
        f"asociada al proveedor {proveedor}. La latencia presentó valores entre "
        f"{minimos['latencia_ms']} ms y {maximos['latencia_ms']} ms; el jitter entre "
        f"{minimos['jitter_ms']} ms y {maximos['jitter_ms']} ms; y la pérdida de paquetes entre "
        f"{minimos['perdida_paquetes']}% y {maximos['perdida_paquetes']}%. "
        f"La velocidad de descarga varió entre {minimos['descarga_mbps']} Mbps y {maximos['descarga_mbps']} Mbps, "
        f"mientras que la velocidad de subida varió entre {minimos['subida_mbps']} Mbps y {maximos['subida_mbps']} Mbps. "
        f"Considerando el plan contratado de {plan_descarga}/{plan_subida} Mbps, el valor máximo observado representa "
        f"un CVB de {cumplimiento_descarga_max}% y un CVS de {cumplimiento_subida_max}%. "
        f"La evaluación se realiza con umbrales fijos de la RAR ATT-DJ-RAR-TL LP 700/2025 para AAF clase 3AAF: "
        f"LAT ≤ {PARAMETROS_CUMPLIMIENTO_DEFAULT['latenciaMaximaMs']} ms, JIT ≤ {PARAMETROS_CUMPLIMIENTO_DEFAULT['jitterMaximoMs']} ms, "
        f"PP ≤ {PARAMETROS_CUMPLIMIENTO_DEFAULT['perdidaMaximaPct']}%, TES ≤ {PARAMETROS_CUMPLIMIENTO_DEFAULT['tesMaximoMs']} ms, "
        f"TEES ≥ {PARAMETROS_CUMPLIMIENTO_DEFAULT['teesMinimoPct']}%, CVB ≥ {PARAMETROS_CUMPLIMIENTO_DEFAULT['cvbMinimoPct']}% y "
        f"CVS ≥ {PARAMETROS_CUMPLIMIENTO_DEFAULT['cvsMinimoPct']}%. "
        f"Con base en los valores mínimos y máximos registrados, el resultado normativo de la jornada se clasifica como {estado_general}."
    )


def analizar_periodo(mediciones, inicio, fin, plan_descarga, plan_subida, con_perfil):
    tz = ZoneInfo("America/La_Paz")
    def local(t):
        return t.astimezone(tz).strftime("%d/%m %H:%M:%S")
    datos = sorted([(fecha_utc(m.get("timestamp")), m) for m in mediciones if fecha_utc(m.get("timestamp"))], key=lambda x: x[0])
    if not datos:
        return ["No hay registros en el intervalo seleccionado; no es posible evaluar su comportamiento."]
    n = len(datos)
    textos = [f"Intervalo solicitado: {local(inicio)} a {local(fin)} (hora de Bolivia, fin excluido). Se registraron {n} ciclos entre {local(datos[0][0])} y {local(datos[-1][0])}. Intervalo nominal: 20 min."]
    saltos = [(a[0], b[0]) for a, b in zip(datos, datos[1:]) if (b[0]-a[0]).total_seconds() > 1800]
    if saltos:
        a, b = max(saltos, key=lambda ab: ab[1]-ab[0])
        textos.append(f"Se identificaron {len(saltos)} saltos entre registros mayores a 30 min; el mayor fue de {(b-a).total_seconds()/60:.1f} min ({local(a)} a {local(b)}). Un vacío de adquisición no demuestra una caída de Internet.")
    else:
        textos.append("No se observaron saltos internos superiores a 30 min entre los registros; esto no garantiza cobertura de todo el intervalo solicitado.")
    p = PARAMETROS_CUMPLIMIENTO_DEFAULT
    specs = [("latencia_ms", "Latencia", "ms", p["latenciaMaximaMs"], False),
             ("jitter_ms", "Jitter", "ms", p["jitterMaximoMs"], False),
             ("perdida_paquetes", "Pérdida", "%", p["perdidaMaximaPct"], False),
             ("tes_ms", "TES", "ms", p["tesMaximoMs"], False),
             ("tees_pct", "TEES", "%", p["teesMinimoPct"], True),
             ("ookla_descarga_mbps", "Descarga Ookla", "Mbps", plan_descarga*p["cvbMinimoPct"]/100 if con_perfil and plan_descarga>0 else None, True),
             ("ookla_subida_mbps", "Subida Ookla", "Mbps", plan_subida*p["cvsMinimoPct"]/100 if con_perfil and plan_subida>0 else None, True),
             ("iperf_descarga_mbps", "Descarga iperf3", "Mbps", None, True),
             ("iperf_subida_mbps", "Subida iperf3", "Mbps", None, True),
             ("http_ms", "HTTP (unidad registrada)", "ms", None, False)]
    for key, nombre, unidad, limite, minimo in specs:
        serie = [(t, numero_finito(m.get(key))) for t,m in datos]
        validos = [(t,v) for t,v in serie if v is not None]
        if not validos:
            textos.append(f"{nombre}: sin datos válidos (0/{n}).")
            continue
        tmin, vmin = min(validos, key=lambda tv: tv[1]); tmax, vmax = max(validos, key=lambda tv: tv[1])
        texto = f"{nombre}: {len(validos)}/{n} resultados válidos; media {mean(v for _,v in validos):.2f} {unidad}; mínimo {vmin:.2f} {unidad} a las {local(tmin)} y máximo {vmax:.2f} {unidad} a las {local(tmax)}."
        if limite is not None:
            bloques, actual = [], []
            for t,v in serie:
                fuera = v is not None and (v < limite if minimo else v > limite)
                if actual and (not fuera or (t-actual[-1]).total_seconds()>1800):
                    bloques.append(actual); actual=[]
                if fuera: actual.append(t)
            if actual: bloques.append(actual)
            nf = sum(map(len,bloques))
            texto += f" {nf}/{len(validos)} fuera del umbral de referencia ({'mín.' if minimo else 'máx.'} {limite:g} {unidad})."
            sostenidos = [x for x in bloques if len(x)>=2]
            if sostenidos:
                largo = max(sostenidos, key=len)
                texto += f" Se observaron {len(sostenidos)} secuencias consecutivas fuera del umbral; la más extensa abarcó {len(largo)} registros, de {local(largo[0])} a {local(largo[-1])}."
        if key.startswith("ookla_") and len(validos)>=4:
            base = median(v for _,v in validos)
            horas = {}
            for t,v in validos:
                h=t.astimezone(tz).replace(minute=0,second=0,microsecond=0)
                horas.setdefault(h, []).append(v)
            completas = [(h,mean(vs),len(vs)) for h,vs in horas.items() if len(vs)>=2]
            if completas and base>0:
                h,v,k = min(completas,key=lambda x:x[1])
                if v <= base*.8:
                    texto += f" La hora con menor media (al menos 2 resultados) fue {local(h)}: {v:.2f} {unidad} (n={k}), {(1-v/base)*100:.1f}% por debajo de la mediana del periodo."
        textos.append(texto)
    textos.append("Para HTTP debe verificarse la consistencia de unidades e implementación entre versiones de la sonda.")
    if not con_perfil:
        textos.append("Sin perfil seleccionado no se comparan velocidades con el plan, porque este puede haber cambiado durante el intervalo.")
    textos.append("Los umbrales son referencias configuradas en Nexora; los resultados por muestra no equivalen a una certificación regulatoria. Una degradación puede ser compatible con congestión, pero no permite atribuir su causa sin información adicional. Los datos faltantes se excluyen, no se consideran cero.")
    return textos


@app.get("/reportes/diario/{sonda_id}")
def obtener_reporte_diario(
    sonda_id: str,
    fecha: Optional[str] = None,
    perfil_id: Optional[str] = None,
    inicio: Optional[str] = None,
    fin: Optional[str] = None,
    user=Depends(usuario_actual)
):
    """
    Genera un reporte diario para una sonda.

    Si se envía perfil_id, limita las mediciones al periodo de ese perfil
    y usa sus datos de ubicación, proveedor y plan contratado.

    Ejemplos:
    /reportes/diario/raspi01?fecha=2026-06-03
    /reportes/diario/raspi01?fecha=2026-06-03&perfil_id=perfil_xxx
    """

    perfil = None

    if perfil_id:
        perfil = buscar_perfil(perfil_id)

        if not perfil:
            raise HTTPException(
                status_code=404,
                detail="Perfil de medición no encontrado."
            )

        if perfil.get("sonda") != sonda_id:
            raise HTTPException(
                status_code=409,
                detail="El perfil seleccionado no pertenece a la sonda indicada."
            )

    if inicio is not None or fin is not None:
        fecha_inicio, fecha_fin = validar_intervalo(inicio, fin)
    else:
        try:
            fecha_inicio = datetime.fromisoformat(f"{fecha}T00:00:00-04:00")
            fecha_fin = fecha_inicio + timedelta(days=1)
        except (ValueError, TypeError):
            raise HTTPException(status_code=400, detail="Formato de fecha inválido. Usa YYYY-MM-DD.")
    zona = ZoneInfo("America/La_Paz")
    fecha = fecha_inicio.astimezone(zona).strftime("%Y-%m-%d")
    periodo = f"{fecha_inicio.astimezone(zona):%Y-%m-%d %H:%M} a {fecha_fin.astimezone(zona):%Y-%m-%d %H:%M} (Bolivia)"
    rows = filas_intervalo(sonda_id, fecha_inicio, fecha_fin, perfil)

    sonda = buscar_sonda(sonda_id) or {}

    proveedores_detectados = proveedores_detectados_en_filas(rows)
    if len(proveedores_detectados) == 1:
        proveedor = proveedores_detectados[0]
    elif len(proveedores_detectados) > 1:
        proveedor = ", ".join(proveedores_detectados)
    else:
        proveedor = "desconocido"

    if perfil:
        ubicacion = perfil.get("ubicacion", "desconocida")
        tipo_conexion = perfil.get("tecnologiaAcceso", "No definido")
        plan_descarga = float(perfil.get("planDescargaMbps", 0) or 0)
        plan_subida = float(perfil.get("planSubidaMbps", 0) or 0)
    else:
        ubicacion = sonda.get("ubicacion", "desconocida")
        tipo_conexion = sonda.get("tipoConexion", "No definido")
        plan_descarga = float(sonda.get("planDescargaMbps", 0) or 0)
        plan_subida = float(sonda.get("planSubidaMbps", 0) or 0)

    mediciones = []

    for row in rows:
        tiempo = valor(row, "time", defecto="")

        mediciones.append({
            "timestamp": fecha_utc(tiempo).isoformat(),
            "fecha": convertir_hora_bolivia(tiempo, "%Y-%m-%d"),
            "hora": convertir_hora_bolivia(tiempo, "%H:%M:%S"),
            "proveedor": valor(row, "proveedor_detectado", "ookla_isp", defecto="desconocido"),
            "interfaz": valor(row, "interfaz_medicion", defecto=""),
            "tipo_conexion": valor(row, "tipo_conexion_medicion", defecto=""),
            "latencia_ms": valor(row, "latencia_promedio_ms", "latency_ms", defecto=None),
            "jitter_ms": valor(row, "jitter_ms", defecto=None),
            "perdida_paquetes": valor(row, "perdida_porcentaje", "packet_loss", defecto=None),
            "tes_ms": valor(row, "tes_ms", defecto=None),
            "tees_pct": valor(row, "tees_pct", defecto=None),
            "descarga_mbps": valor(row, "vb_mbps", "download_mbps", defecto=None),
            "subida_mbps": valor(row, "vs_mbps", "upload_mbps", defecto=None),
            "ookla_descarga_mbps": valor(row, "ookla_vb_mbps", defecto=None),
            "ookla_subida_mbps": valor(row, "ookla_vs_mbps", defecto=None),
            "iperf_descarga_mbps": valor(row, "iperf_vb_mbps", defecto=None),
            "iperf_subida_mbps": valor(row, "iperf_vs_mbps", defecto=None),
            "http_ms": valor(row, "http_ms", "tiempo_respuesta_promedio_ms", defecto=None),
        })

    for m in mediciones:
        for k in ("latencia_ms", "jitter_ms", "perdida_paquetes", "tes_ms", "tees_pct", "descarga_mbps", "subida_mbps", "ookla_descarga_mbps", "ookla_subida_mbps", "iperf_descarga_mbps", "iperf_subida_mbps", "http_ms"):
            m[k] = numero_finito(m[k])

    latencias = [m["latencia_ms"] for m in mediciones]
    jitters = [m["jitter_ms"] for m in mediciones]
    perdidas = [m["perdida_paquetes"] for m in mediciones]
    tes = [m["tes_ms"] for m in mediciones]
    tees = [m["tees_pct"] for m in mediciones]
    descargas = [m["ookla_descarga_mbps"] for m in mediciones]
    subidas = [m["ookla_subida_mbps"] for m in mediciones]

    minimos = {
        "latencia_ms": calcular_minimo(latencias),
        "jitter_ms": calcular_minimo(jitters),
        "perdida_paquetes": calcular_minimo(perdidas),
        "tes_ms": calcular_minimo(tes),
        "tees_pct": calcular_minimo(tees),
        "descarga_mbps": calcular_minimo(descargas),
        "subida_mbps": calcular_minimo(subidas)
    }

    maximos = {
        "latencia_ms": calcular_maximo(latencias),
        "jitter_ms": calcular_maximo(jitters),
        "perdida_paquetes": calcular_maximo(perdidas),
        "tes_ms": calcular_maximo(tes),
        "tees_pct": calcular_maximo(tees),
        "descarga_mbps": calcular_maximo(descargas),
        "subida_mbps": calcular_maximo(subidas)
    }

    cumplimiento_descarga_max = porcentaje_cumplimiento(
        maximos["descarga_mbps"],
        plan_descarga if perfil else 0
    )

    cumplimiento_subida_max = porcentaje_cumplimiento(
        maximos["subida_mbps"],
        plan_subida if perfil else 0
    )

    estado_descarga = calcular_estado_cvb(cumplimiento_descarga_max)
    estado_subida = calcular_estado_cvs(cumplimiento_subida_max)
    estado_latencia = cumple_maximo(maximos["latencia_ms"], PARAMETROS_CUMPLIMIENTO_DEFAULT["latenciaMaximaMs"])
    estado_jitter = cumple_maximo(maximos["jitter_ms"], PARAMETROS_CUMPLIMIENTO_DEFAULT["jitterMaximoMs"])
    estado_perdida = cumple_maximo(maximos["perdida_paquetes"], PARAMETROS_CUMPLIMIENTO_DEFAULT["perdidaMaximaPct"])
    estado_tes = cumple_maximo(maximos["tes_ms"], PARAMETROS_CUMPLIMIENTO_DEFAULT["tesMaximoMs"])
    estado_tees = cumple_minimo(minimos["tees_pct"], PARAMETROS_CUMPLIMIENTO_DEFAULT["teesMinimoPct"])

    estados = [
        estado_descarga,
        estado_subida,
        estado_latencia,
        estado_jitter,
        estado_perdida,
        estado_tes,
        estado_tees
    ]

    if len(mediciones) == 0:
        estado_general = "Sin datos"
    elif "No cumple" in estados:
        estado_general = "No cumple"
    elif "Sin datos" in estados or any(m.get(k) is None for m in mediciones for k in ("latencia_ms", "jitter_ms", "perdida_paquetes", "tes_ms", "tees_pct", "ookla_descarga_mbps", "ookla_subida_mbps")):
        estado_general = "Parcial"
    else:
        estado_general = "Cumple"

    analisis = analizar_periodo(mediciones, fecha_inicio, fecha_fin, plan_descarga, plan_subida, bool(perfil))
    # Conservar los campos de resumen anteriores, pero describir el periodo real.
    conclusion = " ".join(analisis)
    return {
        "ok": True,
        "periodo": periodo,
        "inicio": fecha_inicio.isoformat(),
        "fin": fecha_fin.isoformat(),
        "analisisTemporal": analisis,
        "fecha": fecha,
        "perfil": perfil,
        "sonda": {
            "id": sonda_id,
            "proveedor": proveedor,
            "proveedoresDetectados": proveedores_detectados,
            "ubicacion": ubicacion,
            "tipoConexion": tipo_conexion,
            "planDescargaMbps": plan_descarga,
            "planSubidaMbps": plan_subida
        },
        "normativa": PARAMETROS_CUMPLIMIENTO_DEFAULT,
        "resumen": {
            "totalMediciones": len(mediciones),
            "minimos": minimos,
            "maximos": maximos,
            "cvbMaxPct": cumplimiento_descarga_max,
            "cvsMaxPct": cumplimiento_subida_max,
            "cumplimientoDescargaMaxPct": cumplimiento_descarga_max,
            "cumplimientoSubidaMaxPct": cumplimiento_subida_max,
            "estadoDescarga": estado_descarga,
            "estadoSubida": estado_subida,
            "estadoLatencia": estado_latencia,
            "estadoJitter": estado_jitter,
            "estadoPerdida": estado_perdida,
            "estadoTES": estado_tes,
            "estadoTEES": estado_tees,
            "estadoGeneral": estado_general
        },
        "conclusion": conclusion,
        "mediciones": mediciones
    }


@app.get("/dashboard")
def dashboard(user=Depends(usuario_actual)):
    return {
        "ok": True,
        "message": "Acceso permitido al dashboard",
        "user": user
    }


if __name__ == "__main__":
    uvicorn.run(
        "app:app",
        host="127.0.0.1",
        port=8000,
        reload=True
    )
