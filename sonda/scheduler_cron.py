import fcntl
import json
import os
import socket
import subprocess
import sys
import time
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import requests


# ==================================================
# CONFIGURACIÓN GENERAL
# ==================================================

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
SETTINGS_PATH = os.path.join(BASE_DIR, "config", "settings.json")
CONFIG_LOCAL = os.path.join(BASE_DIR, "config_sonda.json")
ULTIMA_EJECUCION = os.path.join(BASE_DIR, "results", "ultima_ejecucion.txt")
ENV_PATH = os.path.join(BASE_DIR, ".env")
PYTHON = os.path.join(BASE_DIR, "venv", "bin", "python")
MAIN = os.path.join(BASE_DIR, "main.py")
LOCK_FILE = "/tmp/sonda_scheduler.lock"

ZONA_BOLIVIA = ZoneInfo("America/La_Paz")
SONDA_ID = "raspi01"
FRECUENCIA_DEFAULT_MIN = 20
TIMEOUT_API = 10
TIMEOUT_MEDICION = 600


# ==================================================
# VARIABLES DE ENTORNO
# ==================================================

def cargar_env():
    """Carga pares CLAVE=VALOR desde .env sin dependencias adicionales."""
    if not os.path.exists(ENV_PATH):
        print(f"Advertencia: no existe el archivo {ENV_PATH}")
        return

    try:
        with open(ENV_PATH, "r", encoding="utf-8") as archivo:
            for linea in archivo:
                linea = linea.strip()

                if not linea or linea.startswith("#") or "=" not in linea:
                    continue

                clave, valor = linea.split("=", 1)
                clave = clave.strip()
                valor = valor.strip()

                if (
                    len(valor) >= 2
                    and valor[0] == valor[-1]
                    and valor[0] in ("'", '"')
                ):
                    valor = valor[1:-1]

                os.environ.setdefault(clave, valor)

    except Exception as e:
        print(f"Error leyendo archivo .env: {e}")


cargar_env()

API_USERNAME = os.getenv("API_USERNAME")
API_PASSWORD = os.getenv("API_PASSWORD")


# ==================================================
# API AWS
# ==================================================

def cargar_api_url():
    """Obtiene el host AWS desde settings.json y construye la URL pública de la API."""
    api_env = os.getenv("API_URL")
    if api_env:
        return api_env.rstrip("/")

    try:
        with open(SETTINGS_PATH, "r", encoding="utf-8") as archivo:
            config = json.load(archivo)

        host = config["velocidad"]["iperf3"]["host"]
        return f"http://{host}/api"

    except Exception as e:
        print(f"Error cargando API_URL desde settings.json: {e}")
        return "http://192.0.2.10/api"


API_URL = cargar_api_url()


# ==================================================
# UTILIDADES
# ==================================================

def ahora_bolivia():
    return datetime.now(ZONA_BOLIVIA)


def formato_fecha(fecha):
    return fecha.strftime("%Y-%m-%d %H:%M:%S")


def obtener_ip_local():
    """Devuelve la IP usada por la ruta de salida activa (Ethernet o Wi-Fi)."""
    socket_udp = None

    try:
        socket_udp = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        socket_udp.connect(("8.8.8.8", 80))
        return socket_udp.getsockname()[0]

    except Exception:
        return ""

    finally:
        if socket_udp is not None:
            socket_udp.close()


def obtener_host_medicion():
    """Obtiene el servidor configurado para la prueba de velocidad."""
    try:
        with open(SETTINGS_PATH, "r", encoding="utf-8") as archivo:
            config = json.load(archivo)

        return str(config.get("velocidad", {}).get("iperf3", {}).get("host") or "192.0.2.10")

    except Exception:
        return "192.0.2.10"


def obtener_conexion_sonda(destino=None):
    """
    Detecta la interfaz que Linux usaría para llegar al servidor de medición.

    Esto permite distinguir entre el medio físico de acceso de la sonda
    (Ethernet/Wi-Fi) y la tecnología del servicio (fibra, HFC, etc.).
    """
    if not destino:
        destino = obtener_host_medicion()

    try:
        resultado = subprocess.run(
            ["ip", "route", "get", str(destino)],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )

        salida = (resultado.stdout or "").strip()
        partes = salida.split()

        if resultado.returncode != 0 or "dev" not in partes:
            return {
                "tipo": "Desconocida",
                "interfaz": "",
            }

        indice_dev = partes.index("dev")

        if indice_dev + 1 >= len(partes):
            return {
                "tipo": "Desconocida",
                "interfaz": "",
            }

        interfaz = partes[indice_dev + 1]

        if interfaz.startswith(("eth", "en")):
            tipo = "Ethernet"
        elif interfaz.startswith(("wlan", "wl")):
            tipo = "Wi-Fi"
        else:
            tipo = "Otra"

        return {
            "tipo": tipo,
            "interfaz": interfaz,
        }

    except Exception:
        return {
            "tipo": "Desconocida",
            "interfaz": "",
        }


# ==================================================
# AUTENTICACIÓN
# ==================================================

def obtener_token():
    if not API_USERNAME or not API_PASSWORD:
        print("Faltan API_USERNAME o API_PASSWORD en el archivo .env.")
        return None

    try:
        respuesta = requests.post(
            f"{API_URL}/auth/login",
            json={
                "username": API_USERNAME,
                "password": API_PASSWORD,
            },
            timeout=TIMEOUT_API,
        )

        if respuesta.status_code == 200:
            token = respuesta.json().get("token")

            if token:
                return token

            print("La API respondió login OK, pero no devolvió token.")
            return None

        print(f"No se pudo iniciar sesión en API. Código: {respuesta.status_code}")
        print("Respuesta del backend:", respuesta.text)
        return None

    except Exception as e:
        print(f"Error conectando con API para login: {e}")
        return None


# ==================================================
# FRECUENCIA DE MEDICIÓN
# ==================================================

def leer_frecuencia_desde_config(config):
    frecuencia = (
        config.get("frecuencia_medicion_min")
        or config.get("frecuenciaMedicionMin")
        or FRECUENCIA_DEFAULT_MIN
    )

    try:
        frecuencia = int(frecuencia)
    except (TypeError, ValueError):
        frecuencia = FRECUENCIA_DEFAULT_MIN

    return max(1, frecuencia)


def obtener_frecuencia_desde_backend(token):
    if not token:
        return None

    try:
        respuesta = requests.get(
            f"{API_URL}/configuracion/sonda-plan",
            headers={"Authorization": f"Bearer {token}"},
            timeout=TIMEOUT_API,
        )

        if respuesta.status_code != 200:
            print(
                "No se pudo leer configuración del backend. "
                f"Código: {respuesta.status_code}"
            )
            print("Respuesta del backend:", respuesta.text)
            return None

        config = respuesta.json()
        frecuencia = leer_frecuencia_desde_config(config)

        print(f"Frecuencia leída desde backend: {frecuencia} minutos")
        return frecuencia

    except Exception as e:
        print(f"Error leyendo configuración desde backend: {e}")
        return None


def obtener_frecuencia_local():
    try:
        if not os.path.exists(CONFIG_LOCAL):
            print(
                "No existe configuración local. "
                f"Usando {FRECUENCIA_DEFAULT_MIN} minutos por defecto."
            )
            return FRECUENCIA_DEFAULT_MIN

        with open(CONFIG_LOCAL, "r", encoding="utf-8") as archivo:
            config = json.load(archivo)

        frecuencia = leer_frecuencia_desde_config(config)
        print(f"Frecuencia leída desde archivo local: {frecuencia} minutos")
        return frecuencia

    except Exception as e:
        print(f"Error leyendo configuración local: {e}")
        return FRECUENCIA_DEFAULT_MIN


def obtener_frecuencia_minutos(token):
    frecuencia_backend = obtener_frecuencia_desde_backend(token)

    if frecuencia_backend is not None:
        return frecuencia_backend

    print("No se pudo obtener la frecuencia desde AWS.")
    print("Usando configuración local.")
    return obtener_frecuencia_local()


# ==================================================
# ÚLTIMA EJECUCIÓN Y PROGRAMACIÓN
# ==================================================

def obtener_ultima_ejecucion():
    try:
        if not os.path.exists(ULTIMA_EJECUCION):
            return None

        with open(ULTIMA_EJECUCION, "r", encoding="utf-8") as archivo:
            contenido = archivo.read().strip()

        return float(contenido)

    except Exception as e:
        print(f"Error leyendo última ejecución: {e}")
        return None


def guardar_ultima_ejecucion(timestamp=None):
    os.makedirs(os.path.dirname(ULTIMA_EJECUCION), exist_ok=True)

    if timestamp is None:
        timestamp = time.time()

    with open(ULTIMA_EJECUCION, "w", encoding="utf-8") as archivo:
        archivo.write(str(timestamp))


def obtener_programacion_medicion(frecuencia_minutos):
    """
    Devuelve la última ejecución y la próxima ejecución en UTC ISO 8601.
    Estos valores son los que usa el frontend para la cuenta regresiva.
    """
    ultima = obtener_ultima_ejecucion()

    if ultima is None:
        return "", ""

    proxima = ultima + (frecuencia_minutos * 60)

    ultima_utc = datetime.fromtimestamp(
        ultima,
        tz=timezone.utc,
    ).isoformat()

    proxima_utc = datetime.fromtimestamp(
        proxima,
        tz=timezone.utc,
    ).isoformat()

    return ultima_utc, proxima_utc


def ya_toca_medir(frecuencia_minutos):
    ultima = obtener_ultima_ejecucion()

    if ultima is None:
        return True

    segundos_transcurridos = time.time() - ultima
    segundos_requeridos = frecuencia_minutos * 60

    return segundos_transcurridos >= segundos_requeridos


def mostrar_proxima_medicion(frecuencia_minutos):
    ultima = obtener_ultima_ejecucion()

    if ultima is None:
        print("Última medición: no registrada")
        print("Próxima medición: en el próximo ciclo del scheduler")
        print("Faltan: 00:00:00")
        return

    proxima = ultima + (frecuencia_minutos * 60)
    restante = max(0, int(proxima - time.time()))

    ultima_dt = datetime.fromtimestamp(ultima, tz=ZONA_BOLIVIA)
    proxima_dt = datetime.fromtimestamp(proxima, tz=ZONA_BOLIVIA)

    horas = restante // 3600
    minutos = (restante % 3600) // 60
    segundos = restante % 60

    print(f"Última medición: {formato_fecha(ultima_dt)}")
    print(f"Próxima medición: {formato_fecha(proxima_dt)}")

    if restante > 0:
        print(f"Faltan: {horas:02d}:{minutos:02d}:{segundos:02d}")
    else:
        print("Faltan: 00:00:00 — ya corresponde realizar una medición.")


# ==================================================
# HEARTBEAT
# ==================================================

def enviar_heartbeat(token, frecuencia_minutos, mensaje="Sonda encendida y scheduler activo"):
    if not token:
        print("No se envió heartbeat porque no hay token.")
        return False

    ultima_ejecucion_utc, proxima_medicion_utc = obtener_programacion_medicion(
        frecuencia_minutos
    )
    conexion = obtener_conexion_sonda()

    print(
        "Conexión detectada: "
        f"{conexion['tipo']}"
        + (f" ({conexion['interfaz']})" if conexion["interfaz"] else "")
    )

    try:
        respuesta = requests.post(
            f"{API_URL}/sondas/heartbeat",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "sonda": SONDA_ID,
                "estado": "online",
                "mensaje": mensaje,
                "ip_local": obtener_ip_local(),
                "tipo_conexion_sonda": conexion["tipo"],
                "interfaz_red": conexion["interfaz"],
                "frecuencia_medicion_min": frecuencia_minutos,
                "ultima_ejecucion_utc": ultima_ejecucion_utc,
                "proxima_medicion_utc": proxima_medicion_utc,
            },
            timeout=TIMEOUT_API,
        )

        if respuesta.status_code == 200:
            print("Heartbeat enviado correctamente.")
            return True

        print(f"No se pudo enviar heartbeat. Código: {respuesta.status_code}")
        print("Respuesta del backend:", respuesta.text)
        return False

    except Exception as e:
        print(f"Error enviando heartbeat: {e}")
        return False


# ==================================================
# EJECUTAR MAIN.PY
# ==================================================

def ejecutar_medicion():
    inicio_medicion = time.time()

    print()
    print(f"[{formato_fecha(ahora_bolivia())}] Ejecutando medición...")
    print()

    try:
        resultado = subprocess.run(
            [PYTHON, MAIN],
            capture_output=True,
            text=True,
            timeout=TIMEOUT_MEDICION,
        )

        if resultado.stdout:
            print(resultado.stdout)

        if resultado.stderr:
            print(resultado.stderr)

        if resultado.returncode == 0:
            # El intervalo se mide entre inicios de medición, igual que en la
            # lógica original del scheduler.
            guardar_ultima_ejecucion(inicio_medicion)

            print(
                f"[{formato_fecha(ahora_bolivia())}] "
                "Medición completada correctamente."
            )
            return True

        print(f"[{formato_fecha(ahora_bolivia())}] Error ejecutando medición.")
        print("No se actualizará la última ejecución.")
        return False

    except subprocess.TimeoutExpired:
        print(
            f"[{formato_fecha(ahora_bolivia())}] "
            "La medición tardó demasiado y fue cancelada."
        )
        print("No se actualizará la última ejecución.")
        return False

    except Exception as e:
        print(f"Error inesperado ejecutando la medición: {e}")
        return False


# ==================================================
# SCHEDULER PRINCIPAL
# ==================================================

def main():
    print()
    print("=" * 60)
    print("SCHEDULER SONDA ATT")
    print(f"Hora Bolivia: {formato_fecha(ahora_bolivia())}")
    print(f"API: {API_URL}")
    print("=" * 60)

    # El scheduler inicia sesión en cada ciclo. De esta forma continúa
    # funcionando aunque FastAPI haya sido reiniciado y los tokens anteriores
    # hayan dejado de existir.
    token = obtener_token()

    # Primero obtenemos la frecuencia para que el mismo heartbeat pueda enviar
    # al backend la programación exacta de la siguiente medición.
    frecuencia = obtener_frecuencia_minutos(token)

    print()
    print(f"Frecuencia configurada: {frecuencia} minutos")

    enviar_heartbeat(token, frecuencia)
    mostrar_proxima_medicion(frecuencia)

    print()

    if ya_toca_medir(frecuencia):
        ejecutada = ejecutar_medicion()

        if ejecutada:
            # main.py ya terminó y ultima_ejecucion.txt ya fue actualizado.
            # Enviamos un segundo heartbeat para que la web reciba de inmediato
            # la nueva próxima medición y reinicie su cuenta regresiva.
            print()
            enviar_heartbeat(token, frecuencia)

            print()
            print("Nueva programación:")
            mostrar_proxima_medicion(frecuencia)

    else:
        print("Todavía no toca medir.")

    print()
    print("=" * 60)
    print()


# ==================================================
# INICIO CON BLOQUEO ANTI-SOLAPAMIENTO
# ==================================================

if __name__ == "__main__":
    lock = open(LOCK_FILE, "w")

    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)

    except BlockingIOError:
        print(
            f"[{formato_fecha(ahora_bolivia())}] "
            "Ya hay otra instancia del scheduler ejecutándose."
        )
        sys.exit(0)

    try:
        main()

    finally:
        fcntl.flock(lock, fcntl.LOCK_UN)
        lock.close()
