import json
import time
import socket
import csv
import os
import subprocess
import unicodedata
from datetime import datetime, timezone

import requests
import psutil
from ping3 import ping
import paho.mqtt.client as mqtt

from server_config import cargar_config

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

MQTT_BROKER = os.getenv("MQTT_BROKER", "localhost")
MQTT_PORT = int(os.getenv("MQTT_PORT", "1883"))
MQTT_TOPIC = os.getenv("MQTT_TOPIC", "nexora/demo/raspi01/mediciones")


# ==================================================
# MÉTRICAS GENERALES DE QoS
# ==================================================

def medir_icmp(host="8.8.8.8", intentos=5, timeout=2):
    tiempos = []
    perdidos = 0

    for _ in range(intentos):
        try:
            rtt = ping(host, timeout=timeout)
            if rtt is None:
                perdidos += 1
            else:
                tiempos.append(round(rtt * 1000, 2))
        except Exception:
            perdidos += 1

        time.sleep(1)

    latencia_promedio = (
        round(sum(tiempos) / len(tiempos), 2)
        if tiempos
        else None
    )
    perdida_porcentaje = round((perdidos / intentos) * 100, 2)

    jitter = None
    if len(tiempos) >= 2:
        diferencias = [
            abs(tiempos[i] - tiempos[i - 1])
            for i in range(1, len(tiempos))
        ]
        jitter = round(sum(diferencias) / len(diferencias), 2)

    return {
        "host": host,
        "latencia_promedio_ms": latencia_promedio,
        "jitter_ms": jitter,
        "paquetes_enviados": intentos,
        "paquetes_recibidos": len(tiempos),
        "paquetes_perdidos": perdidos,
        "perdida_porcentaje": perdida_porcentaje,
        "tiempos_ms": tiempos,
    }


def medir_tcp(host="google.com", puerto=80, intentos=5, timeout=3):
    tiempos_conexion = []
    exitos = 0
    fallidos = 0

    for _ in range(intentos):
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.settimeout(timeout)

        inicio = time.time()
        try:
            sock.connect((host, puerto))
            fin = time.time()
            tes_ms = round((fin - inicio) * 1000, 2)
            tiempos_conexion.append(tes_ms)
            exitos += 1
        except Exception:
            fallidos += 1
        finally:
            sock.close()

        time.sleep(1)

    tes_promedio = (
        round(sum(tiempos_conexion) / len(tiempos_conexion), 2)
        if tiempos_conexion
        else None
    )
    tees = round((exitos / intentos) * 100, 2) if intentos > 0 else None

    return {
        "host": host,
        "puerto": puerto,
        "tiempo_establecimiento_promedio_ms": tes_promedio,
        "tasa_exito_establecimiento_tcp_porcentaje": tees,
        "intentos_totales": intentos,
        "conexiones_exitosas": exitos,
        "conexiones_fallidas": fallidos,
        "tiempos_conexion_ms": tiempos_conexion,
    }


def medir_http(url, timeout=10, intentos=3):
    tiempos = []
    codigo_estado = None
    errores = 0

    for _ in range(intentos):
        try:
            inicio = time.time()
            respuesta = requests.get(url, timeout=timeout)
            fin = time.time()

            codigo_estado = respuesta.status_code
            tiempos.append(round((fin - inicio) * 1000, 2))
        except Exception:
            errores += 1

        time.sleep(1)

    tiempo_promedio = (
        round(sum(tiempos) / len(tiempos), 2)
        if tiempos
        else None
    )

    return {
        "url": url,
        "codigo_estado": codigo_estado,
        "tiempo_respuesta_promedio_ms": tiempo_promedio,
        "intentos": intentos,
        "errores": errores,
        "tiempos_ms": tiempos,
    }


# ==================================================
# SELECCIÓN AUTOMÁTICA DE INTERFAZ
# Prioridad: Ethernet (eth0) > Wi-Fi (wlan0)
# ==================================================

def obtener_ipv4_interfaz(interfaz):
    """Devuelve la IPv4 de una interfaz o None si no tiene dirección."""
    try:
        proceso = subprocess.run(
            ["ip", "-4", "-o", "addr", "show", "dev", interfaz],
            capture_output=True,
            text=True,
            timeout=5,
        )

        if proceso.returncode != 0:
            return None

        for linea in proceso.stdout.splitlines():
            partes = linea.split()
            if "inet" in partes:
                indice = partes.index("inet")
                return partes[indice + 1].split("/")[0]

        return None

    except Exception:
        return None


def interfaz_existe(interfaz):
    return os.path.exists(f"/sys/class/net/{interfaz}")


def ethernet_conectado():
    """Comprueba enlace físico en eth0 mediante carrier."""
    carrier = "/sys/class/net/eth0/carrier"

    try:
        if not os.path.exists(carrier):
            return False

        with open(carrier, "r", encoding="utf-8") as archivo:
            return archivo.read().strip() == "1"

    except Exception:
        return False


def wifi_conectado():
    """Considera wlan0 disponible cuando existe, está arriba y tiene IPv4."""
    if not interfaz_existe("wlan0"):
        return False

    operstate = "/sys/class/net/wlan0/operstate"

    try:
        if os.path.exists(operstate):
            with open(operstate, "r", encoding="utf-8") as archivo:
                estado = archivo.read().strip().lower()

            if estado not in {"up", "unknown"}:
                return False
    except Exception:
        pass

    return obtener_ipv4_interfaz("wlan0") is not None


def seleccionar_interfaz_medicion():
    """
    Selecciona una sola interfaz para TODO el bloque de velocidad.

    1. Si eth0 tiene enlace físico e IPv4 -> Ethernet.
    2. Si no, pero wlan0 está conectada y tiene IPv4 -> Wi-Fi.
    3. Si ninguna está disponible -> None.
    """
    ip_eth = obtener_ipv4_interfaz("eth0")

    if ethernet_conectado() and ip_eth:
        return {
            "tipo": "Ethernet",
            "interfaz": "eth0",
            "ip_local": ip_eth,
        }

    ip_wifi = obtener_ipv4_interfaz("wlan0")

    if wifi_conectado() and ip_wifi:
        return {
            "tipo": "Wi-Fi",
            "interfaz": "wlan0",
            "ip_local": ip_wifi,
        }

    return None



# ==================================================
# DETECCIÓN AUTOMÁTICA DEL PROVEEDOR DE INTERNET
# Se consulta la IP pública usando la MISMA interfaz
# elegida para las pruebas de velocidad.
# ==================================================

def normalizar_texto(texto):
    """Normaliza texto para comparar nombres de operadores y aliases."""
    texto = str(texto or "").strip().lower()
    texto = unicodedata.normalize("NFD", texto)
    texto = "".join(
        caracter
        for caracter in texto
        if unicodedata.category(caracter) != "Mn"
    )
    return " ".join(texto.split())


def consultar_info_ip_publica(interfaz, timeout=10):
    """
    Consulta información pública de la conexión obligando a curl a salir
    por la interfaz seleccionada. Se prueban dos servicios sin API key.

    Devuelve un dict normalizado:
    {
        "ip_publica": "...",
        "org": "...",
        "asn": "...",
        "isp": "...",
        "fuente": "ipinfo.io" | "ipapi.co"
    }
    """
    servicios = [
        {
            "nombre": "ipinfo.io",
            "url": "https://ipinfo.io/json",
        },
        {
            "nombre": "ipapi.co",
            "url": "https://ipapi.co/json/",
        },
    ]

    errores = []

    for servicio in servicios:
        comando = [
            "curl",
            "--interface", interfaz,
            "--silent",
            "--show-error",
            "--location",
            "--max-time", str(timeout),
            servicio["url"],
        ]

        try:
            proceso = subprocess.run(
                comando,
                capture_output=True,
                text=True,
                timeout=timeout + 5,
            )

            if proceso.returncode != 0:
                errores.append(
                    f"{servicio['nombre']}: "
                    f"{proceso.stderr.strip() or 'error de consulta'}"
                )
                continue

            salida = proceso.stdout.strip()
            if not salida:
                errores.append(
                    f"{servicio['nombre']}: respuesta vacía"
                )
                continue

            datos = json.loads(salida)

            if servicio["nombre"] == "ipinfo.io":
                org = datos.get("org") or ""
                ip_publica = datos.get("ip")
                asn = ""
                isp = org

                # ipinfo suele devolver: "AS12345 Nombre del operador"
                if org.upper().startswith("AS"):
                    partes = org.split(maxsplit=1)
                    asn = partes[0]
                    if len(partes) > 1:
                        isp = partes[1]

            else:
                ip_publica = datos.get("ip")
                org = (
                    datos.get("org")
                    or datos.get("organization")
                    or datos.get("isp")
                    or ""
                )
                asn = datos.get("asn") or ""
                isp = (
                    datos.get("org")
                    or datos.get("isp")
                    or datos.get("organization")
                    or ""
                )

            if not ip_publica:
                errores.append(
                    f"{servicio['nombre']}: no devolvió IP pública"
                )
                continue

            return {
                "ip_publica": ip_publica,
                "org": org,
                "asn": asn,
                "isp": isp,
                "fuente": servicio["nombre"],
                "estado": "ok",
            }

        except FileNotFoundError:
            return {
                "estado": "error",
                "detalle": (
                    "curl no está instalado; no se pudo detectar "
                    "automáticamente el proveedor."
                ),
            }
        except subprocess.TimeoutExpired:
            errores.append(
                f"{servicio['nombre']}: tiempo de espera agotado"
            )
        except json.JSONDecodeError:
            errores.append(
                f"{servicio['nombre']}: respuesta JSON inválida"
            )
        except Exception as e:
            errores.append(
                f"{servicio['nombre']}: {e}"
            )

    return {
        "estado": "error",
        "detalle": " | ".join(errores) or (
            "No se pudo consultar la IP pública."
        ),
    }


def identificar_proveedor(info_ip, ookla_cfg):
    """
    Compara ISP/organización/ASN con los aliases configurados en settings.json.
    Devuelve el servidor Ookla correspondiente cuando existe coincidencia.
    """
    proveedores = ookla_cfg.get("proveedores", {})

    texto_busqueda = " ".join(
        str(info_ip.get(campo) or "")
        for campo in ("isp", "org", "asn")
    )
    texto_normalizado = normalizar_texto(texto_busqueda)

    for nombre, datos in proveedores.items():
        aliases = list(datos.get("aliases", []))
        aliases.append(nombre)

        for alias in aliases:
            alias_normalizado = normalizar_texto(alias)

            if alias_normalizado and alias_normalizado in texto_normalizado:
                return {
                    "nombre": nombre,
                    "detectado": True,
                    "server_id": datos.get("server_id"),
                    "server_name": datos.get("server_name", nombre),
                    "server_location": datos.get(
                        "server_location",
                        "La Paz, Bolivia",
                    ),
                    "coincidencia": alias,
                }

    return {
        "nombre": (
            info_ip.get("isp")
            or info_ip.get("org")
            or "Desconocido"
        ),
        "detectado": False,
        "server_id": None,
        "server_name": None,
        "server_location": None,
        "coincidencia": None,
    }


def detectar_proveedor_internet(conexion, ookla_cfg):
    """
    Detecta el proveedor de Internet sobre la misma interfaz elegida
    para Ookla e iperf3 y selecciona el servidor Speedtest asociado.
    """
    interfaz = conexion["interfaz"]
    timeout = int(
        ookla_cfg.get("timeout_deteccion_proveedor_seg", 10)
    )

    info_ip = consultar_info_ip_publica(
        interfaz,
        timeout=timeout,
    )

    if info_ip.get("estado") != "ok":
        return {
            "estado": "error",
            "detectado": False,
            "nombre": "Desconocido",
            "ip_publica": None,
            "org": None,
            "asn": None,
            "fuente": None,
            "server_id": None,
            "server_name": None,
            "server_location": None,
            "detalle": info_ip.get(
                "detalle",
                "No se pudo detectar el proveedor.",
            ),
        }

    proveedor = identificar_proveedor(
        info_ip,
        ookla_cfg,
    )

    return {
        "estado": "ok",
        "detectado": proveedor["detectado"],
        "nombre": proveedor["nombre"],
        "ip_publica": info_ip.get("ip_publica"),
        "org": info_ip.get("org"),
        "asn": info_ip.get("asn"),
        "fuente": info_ip.get("fuente"),
        "server_id": proveedor.get("server_id"),
        "server_name": proveedor.get("server_name"),
        "server_location": proveedor.get("server_location"),
        "coincidencia": proveedor.get("coincidencia"),
    }


# ==================================================
# MEDICIÓN DE VELOCIDAD CON IPERF3
# Servidor de referencia remoto: AWS Ohio
# ==================================================

def ejecutar_iperf3(vel_cfg, conexion, reverse=False):
    """
    Ejecuta iperf3 TCP multi-stream usando la misma interfaz elegida
    para toda la medición.

    reverse=False: Raspberry -> servidor (subida)
    reverse=True:  servidor -> Raspberry (descarga)
    """
    host = vel_cfg["host"]
    puerto = int(vel_cfg.get("puerto", 5201))
    flujos = int(vel_cfg.get("flujos_paralelos", 8))
    duracion = int(vel_cfg.get("duracion_seg", 10))
    timeout = int(vel_cfg.get("timeout_seg", duracion + 20))

    ip_local = conexion["ip_local"]
    interfaz = conexion["interfaz"]
    tipo_conexion = conexion["tipo"]

    comando = [
        "iperf3",
        "-c", host,
        "-B", ip_local,
        "-p", str(puerto),
        "-P", str(flujos),
        "-t", str(duracion),
        "-J",
    ]

    if reverse:
        comando.append("-R")

    tipo = "descarga_iperf3" if reverse else "subida_iperf3"

    datos_base = {
        "tipo": tipo,
        "protocolo": "TCP",
        "herramienta": "iperf3",
        "servidor": host,
        "puerto": puerto,
        "flujos_paralelos": flujos,
        "duracion_seg": duracion,
        "interfaz": interfaz,
        "tipo_conexion": tipo_conexion,
        "ip_local": ip_local,
    }

    try:
        proceso = subprocess.run(
            comando,
            capture_output=True,
            text=True,
            timeout=timeout,
        )

        salida = proceso.stdout.strip()

        if not salida:
            detalle = (
                proceso.stderr.strip()
                or f"iperf3 terminó con código {proceso.returncode}"
            )
            return {
                **datos_base,
                "estado": "error",
                "detalle": detalle,
            }

        datos = json.loads(salida)

        if datos.get("error"):
            return {
                **datos_base,
                "estado": "error",
                "detalle": datos["error"],
            }

        fin = datos.get("end", {})
        sum_received = fin.get("sum_received", {})
        sum_sent = fin.get("sum_sent", {})

        bits_por_segundo = sum_received.get("bits_per_second")
        if bits_por_segundo is None:
            bits_por_segundo = sum_sent.get("bits_per_second")

        if bits_por_segundo is None:
            return {
                **datos_base,
                "estado": "error",
                "detalle": "iperf3 no devolvió bits_per_second",
            }

        return {
            **datos_base,
            "bytes_recibidos": sum_received.get("bytes"),
            "retransmisiones": sum_sent.get("retransmits"),
            "velocidad_mbps": round(bits_por_segundo / 1_000_000, 2),
            "estado": "ok",
        }

    except subprocess.TimeoutExpired:
        return {
            **datos_base,
            "estado": "error",
            "detalle": f"Tiempo de espera agotado después de {timeout} s",
        }
    except FileNotFoundError:
        return {
            **datos_base,
            "estado": "error",
            "detalle": "iperf3 no está instalado en la Raspberry Pi",
        }
    except json.JSONDecodeError as e:
        return {
            **datos_base,
            "estado": "error",
            "detalle": f"No se pudo interpretar la salida JSON de iperf3: {e}",
        }
    except Exception as e:
        return {
            **datos_base,
            "estado": "error",
            "detalle": str(e),
        }


def medir_descarga_iperf3(vel_cfg, conexion):
    return ejecutar_iperf3(vel_cfg, conexion, reverse=True)


def medir_subida_iperf3(vel_cfg, conexion):
    return ejecutar_iperf3(vel_cfg, conexion, reverse=False)


# ==================================================
# MEDICIÓN DE VELOCIDAD CON OOKLA SPEEDTEST CLI
# Servidor local: TIGO La Paz, Bolivia (ID 4750)
# ==================================================

def medir_velocidad_ookla(vel_cfg, conexion, proveedor):
    """
    Ejecuta una única prueba de Ookla sobre la interfaz seleccionada.

    Si el ISP fue reconocido, fuerza el servidor Ookla del mismo proveedor.
    Si no fue reconocido, deja que Speedtest seleccione automáticamente
    un servidor cercano. La misma ejecución entrega descarga y subida.
    """
    timeout = int(vel_cfg.get("timeout_seg", 90))
    intentos = max(1, int(vel_cfg.get("intentos", 2)))
    espera_reintento = int(vel_cfg.get("espera_reintento_seg", 5))

    interfaz = conexion["interfaz"]
    tipo_conexion = conexion["tipo"]
    ip_local = conexion["ip_local"]

    servidor_id = proveedor.get("server_id")
    servidor_esperado = proveedor.get("server_name")
    proveedor_nombre = proveedor.get("nombre", "Desconocido")
    proveedor_detectado = bool(proveedor.get("detectado"))

    comando_base = [
        "/usr/bin/speedtest",
        "--interface", interfaz,
        "--format=json",
        "--accept-license",
        "--accept-gdpr",
    ]

    # Solo se fuerza un servidor cuando reconocimos el proveedor.
    if servidor_id:
        comando_base[3:3] = [
            "--server-id",
            str(servidor_id),
        ]
        modo_seleccion = "servidor_del_proveedor"
    else:
        modo_seleccion = "automatico_ookla"

    ultimo_detalle = "Error desconocido ejecutando Ookla"

    for intento in range(1, intentos + 1):
        try:
            proceso = subprocess.run(
                comando_base,
                capture_output=True,
                text=True,
                timeout=timeout,
            )

            salida = proceso.stdout.strip()

            if proceso.returncode != 0 or not salida:
                ultimo_detalle = (
                    proceso.stderr.strip()
                    or f"Speedtest terminó con código {proceso.returncode}"
                )
                raise RuntimeError(ultimo_detalle)

            datos = json.loads(salida)

            download = datos.get("download", {})
            upload = datos.get("upload", {})
            ping_datos = datos.get("ping", {})
            server = datos.get("server", {})

            download_bandwidth = download.get("bandwidth")
            upload_bandwidth = upload.get("bandwidth")

            if download_bandwidth is None or upload_bandwidth is None:
                raise ValueError(
                    "Ookla no devolvió los campos download/upload esperados"
                )

            descarga_mbps = (
                float(download_bandwidth) * 8
            ) / 1_000_000
            subida_mbps = (
                float(upload_bandwidth) * 8
            ) / 1_000_000

            servidor_nombre = (
                server.get("name")
                or servidor_esperado
                or "Servidor Ookla"
            )
            servidor_ubicacion = server.get("location") or ""
            servidor_pais = server.get("country") or ""

            servidor_texto = " - ".join(
                str(x)
                for x in [
                    servidor_nombre,
                    servidor_ubicacion,
                    servidor_pais,
                ]
                if x
            )

            comunes = {
                "herramienta": "Ookla Speedtest CLI",
                "modo_seleccion_servidor": modo_seleccion,
                "proveedor_detectado": proveedor_nombre,
                "proveedor_reconocido": proveedor_detectado,
                "ip_publica": proveedor.get("ip_publica"),
                "asn": proveedor.get("asn"),
                "organizacion_ip": proveedor.get("org"),
                "servidor_id": server.get(
                    "id",
                    servidor_id,
                ),
                "servidor": servidor_texto,
                "interfaz": interfaz,
                "tipo_conexion": tipo_conexion,
                "ip_local": ip_local,
                "latencia_servidor_ms": ping_datos.get(
                    "latency"
                ),
                "jitter_servidor_ms": ping_datos.get(
                    "jitter"
                ),
                "perdida_porcentaje": datos.get(
                    "packetLoss"
                ),
                "isp_reportado_ookla": datos.get("isp"),
                "resultado_url": datos.get(
                    "result",
                    {},
                ).get("url"),
                "intento": intento,
            }

            return {
                "descarga": {
                    "tipo": "descarga_speedtest",
                    **comunes,
                    "velocidad_mbps": round(
                        descarga_mbps,
                        2,
                    ),
                    "bytes_transferidos": download.get(
                        "bytes"
                    ),
                    "estado": "ok",
                },
                "subida": {
                    "tipo": "subida_speedtest",
                    **comunes,
                    "velocidad_mbps": round(
                        subida_mbps,
                        2,
                    ),
                    "bytes_transferidos": upload.get(
                        "bytes"
                    ),
                    "estado": "ok",
                },
            }

        except subprocess.TimeoutExpired:
            ultimo_detalle = (
                f"Tiempo de espera agotado después de {timeout} s"
            )
        except FileNotFoundError:
            ultimo_detalle = (
                "Ookla Speedtest CLI no está instalado en la Raspberry Pi"
            )
            break
        except json.JSONDecodeError as e:
            ultimo_detalle = (
                "No se pudo interpretar la salida JSON "
                f"de Ookla: {e}"
            )
        except Exception as e:
            ultimo_detalle = str(e)

        if intento < intentos:
            print(
                f"Ookla falló en el intento {intento}/{intentos}. "
                f"Reintentando en {espera_reintento} s..."
            )
            time.sleep(espera_reintento)

    datos_error = {
        "herramienta": "Ookla Speedtest CLI",
        "modo_seleccion_servidor": modo_seleccion,
        "proveedor_detectado": proveedor_nombre,
        "proveedor_reconocido": proveedor_detectado,
        "ip_publica": proveedor.get("ip_publica"),
        "asn": proveedor.get("asn"),
        "organizacion_ip": proveedor.get("org"),
        "servidor_id": servidor_id,
        "servidor": servidor_esperado,
        "interfaz": interfaz,
        "tipo_conexion": tipo_conexion,
        "ip_local": ip_local,
        "estado": "error",
        "detalle": ultimo_detalle,
    }

    return {
        "descarga": {
            "tipo": "descarga_speedtest",
            **datos_error,
        },
        "subida": {
            "tipo": "subida_speedtest",
            **datos_error,
        },
    }


def resultado_velocidad_sin_conexion(herramienta, tipo_descarga, tipo_subida):
    base = {
        "herramienta": herramienta,
        "estado": "sin_conexion",
        "detalle": "No se detectó Ethernet ni Wi-Fi disponible para la prueba.",
    }

    return {
        "descarga": {
            "tipo": tipo_descarga,
            **base,
        },
        "subida": {
            "tipo": tipo_subida,
            **base,
        },
    }


# ==================================================
# SISTEMA Y ALMACENAMIENTO LOCAL
# ==================================================

def medir_sistema():
    return {
        "cpu_porcentaje": psutil.cpu_percent(interval=1),
        "memoria_porcentaje": psutil.virtual_memory().percent,
        "disco_porcentaje": psutil.disk_usage("/").percent,
    }


def guardar_ultimo_json(data, archivo):
    os.makedirs(os.path.dirname(archivo), exist_ok=True)
    with open(archivo, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=4, ensure_ascii=False)


def guardar_jsonl(data, archivo):
    os.makedirs(os.path.dirname(archivo), exist_ok=True)
    with open(archivo, "a", encoding="utf-8") as f:
        f.write(json.dumps(data, ensure_ascii=False) + "\n")


def guardar_csv(data, archivo):
    os.makedirs(os.path.dirname(archivo), exist_ok=True)

    iperf = data.get("velocidad", {}).get("iperf3", {})
    ookla = data.get("velocidad", {}).get("ookla", {})
    conexion = data.get("conexion_medicion", {}) or {}

    iperf_descarga = iperf.get("descarga", {}).get("velocidad_mbps")
    iperf_subida = iperf.get("subida", {}).get("velocidad_mbps")
    ookla_descarga = ookla.get("descarga", {}).get("velocidad_mbps")
    ookla_subida = ookla.get("subida", {}).get("velocidad_mbps")

    fila = {
        "timestamp": data["timestamp"],
        "dispositivo": data["dispositivo"],
        "ubicacion": data["ubicacion"],
        "tipo_conexion": conexion.get("tipo"),
        "interfaz_red": conexion.get("interfaz"),
        "ip_local": conexion.get("ip_local"),
        "ip_publica": conexion.get("ip_publica"),
        "proveedor_detectado": conexion.get("proveedor_detectado"),
        "proveedor_reconocido": conexion.get("proveedor_reconocido"),
        "ookla_server_id": ookla.get("descarga", {}).get("servidor_id"),
        "ookla_server": ookla.get("descarga", {}).get("servidor"),
        "ookla_modo_servidor": ookla.get("descarga", {}).get("modo_seleccion_servidor"),
        "lat_ms": data["icmp"]["latencia_promedio_ms"],
        "jit_ms": data["icmp"]["jitter_ms"],
        "pp_pct": data["icmp"]["perdida_porcentaje"],
        "tes_ms": data["tcp"]["tiempo_establecimiento_promedio_ms"],
        "tees_pct": data["tcp"]["tasa_exito_establecimiento_tcp_porcentaje"],
        "http_ms": data["http"]["tiempo_respuesta_promedio_ms"],
        # vb/vs siguen representando la medición principal local (Ookla).
        "vb_mbps": ookla_descarga,
        "vs_mbps": ookla_subida,
        "ookla_vb_mbps": ookla_descarga,
        "ookla_vs_mbps": ookla_subida,
        "iperf_vb_mbps": iperf_descarga,
        "iperf_vs_mbps": iperf_subida,
        "cpu_pct": data["sistema"]["cpu_porcentaje"],
        "mem_pct": data["sistema"]["memoria_porcentaje"],
        "disk_pct": data["sistema"]["disco_porcentaje"],
    }

    archivo_existe = os.path.isfile(archivo)

    with open(archivo, "a", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fila.keys())
        if not archivo_existe:
            writer.writeheader()
        writer.writerow(fila)


# ==================================================
# PUBLICACIÓN MQTT
# ==================================================

def publicar_mqtt(data):
    cola_path = os.path.join(
        BASE_DIR,
        "results",
        "mqtt_pendientes.jsonl",
    )
    os.makedirs(os.path.dirname(cola_path), exist_ok=True)

    # Primero se guarda localmente para no perder la medición.
    with open(cola_path, "a", encoding="utf-8") as f:
        f.write(json.dumps(data, ensure_ascii=False) + "\n")

    with open(cola_path, "r", encoding="utf-8") as f:
        pendientes = [line.strip() for line in f if line.strip()]

    enviados = []
    client = None

    try:
        client = mqtt.Client(
            client_id="sonda_raspi01_publisher",
            callback_api_version=mqtt.CallbackAPIVersion.VERSION1,
            clean_session=False,
        )

        client.connect(MQTT_BROKER, MQTT_PORT, 60)
        client.loop_start()

        for mensaje in pendientes:
            resultado = client.publish(MQTT_TOPIC, mensaje, qos=1)
            resultado.wait_for_publish(timeout=15)

            if resultado.is_published():
                enviados.append(mensaje)
                print("MQTT confirmado")
            else:
                print("MQTT no confirmado, queda pendiente")
                break

    except Exception as e:
        print(f"Error publicando en MQTT: {e}")

    finally:
        if client is not None:
            try:
                client.loop_stop()
                client.disconnect()
            except Exception:
                pass

    restantes = [m for m in pendientes if m not in enviados]

    with open(cola_path, "w", encoding="utf-8") as f:
        for mensaje in restantes:
            f.write(mensaje + "\n")

    print(f"Pendientes MQTT restantes: {len(restantes)}")


# ==================================================
# PROGRAMA PRINCIPAL
# ==================================================

def main():
    config = cargar_config()

    dispositivo = config["dispositivo"]
    ubicacion = config["ubicacion"]

    icmp_cfg = config["icmp"]
    tcp_cfg = config["tcp"]
    http_cfg = config["http"]
    vel_cfg = config["velocidad"]
    iperf_cfg = vel_cfg["iperf3"]
    ookla_cfg = vel_cfg["ookla"]
    alm_cfg = config["almacenamiento"]

    archivo_ultimo = os.path.join(
        BASE_DIR,
        alm_cfg["archivo_ultimo"],
    )
    archivo_jsonl = os.path.join(
        BASE_DIR,
        alm_cfg["archivo_jsonl"],
    )
    archivo_csv = os.path.join(
        BASE_DIR,
        alm_cfg["archivo_csv"],
    )

    timestamp_medicion = datetime.now(timezone.utc).isoformat()

    # La interfaz se decide una sola vez al inicio de la medición.
    conexion_medicion = seleccionar_interfaz_medicion()

    if conexion_medicion:
        print(
            "Interfaz seleccionada: "
            f"{conexion_medicion['tipo']} "
            f"({conexion_medicion['interfaz']}) - "
            f"{conexion_medicion['ip_local']}"
        )

        proveedor_detectado = detectar_proveedor_internet(
            conexion_medicion,
            ookla_cfg,
        )

        conexion_medicion["ip_publica"] = proveedor_detectado.get(
            "ip_publica"
        )
        conexion_medicion["proveedor_detectado"] = (
            proveedor_detectado.get("nombre", "Desconocido")
        )
        conexion_medicion["proveedor_reconocido"] = bool(
            proveedor_detectado.get("detectado")
        )
        conexion_medicion["asn"] = proveedor_detectado.get("asn")

        if proveedor_detectado.get("detectado"):
            print(
                "Proveedor detectado: "
                f"{proveedor_detectado['nombre']} | "
                "Servidor Ookla: "
                f"{proveedor_detectado.get('server_name')} "
                f"(ID {proveedor_detectado.get('server_id')})"
            )
        else:
            print(
                "Proveedor no reconocido automáticamente: "
                f"{proveedor_detectado.get('nombre', 'Desconocido')}. "
                "Ookla seleccionará un servidor automáticamente."
            )
    else:
        proveedor_detectado = {
            "estado": "sin_conexion",
            "detectado": False,
            "nombre": "Desconocido",
            "server_id": None,
            "server_name": None,
        }
        print(
            "No se detectó una conexión utilizable en eth0 ni wlan0."
        )

    # Las métricas ligeras se realizan antes de las pruebas de velocidad
    # para evitar que una prueba pesada influya en latencia/jitter/TCP/HTTP.
    resultado_icmp = medir_icmp(
        host=icmp_cfg["host"],
        intentos=icmp_cfg["intentos"],
        timeout=icmp_cfg["timeout"],
    )

    resultado_tcp = medir_tcp(
        host=tcp_cfg["host"],
        puerto=tcp_cfg["puerto"],
        intentos=tcp_cfg["intentos"],
        timeout=tcp_cfg["timeout"],
    )

    resultado_http = medir_http(
        url=http_cfg["url"],
        timeout=http_cfg["timeout"],
    )

    if conexion_medicion:
        # 1) Ookla contra servidor local de La Paz.
        velocidad_ookla = medir_velocidad_ookla(
            ookla_cfg,
            conexion_medicion,
            proveedor_detectado,
        )

        # Pausa para que ambas metodologías no queden pegadas.
        pausa_metodos = int(
            vel_cfg.get("pausa_entre_metodos_seg", 5)
        )
        if pausa_metodos > 0:
            time.sleep(pausa_metodos)

        # 2) iperf3 contra AWS Ohio usando la MISMA interfaz/IP.
        descarga_iperf = medir_descarga_iperf3(
            iperf_cfg,
            conexion_medicion,
        )

        pausa_iperf = int(
            iperf_cfg.get("pausa_entre_sentidos_seg", 3)
        )
        if pausa_iperf > 0:
            time.sleep(pausa_iperf)

        subida_iperf = medir_subida_iperf3(
            iperf_cfg,
            conexion_medicion,
        )

        velocidad_iperf = {
            "descarga": descarga_iperf,
            "subida": subida_iperf,
        }

    else:
        velocidad_ookla = resultado_velocidad_sin_conexion(
            "Ookla Speedtest CLI",
            "descarga_speedtest",
            "subida_speedtest",
        )

        velocidad_iperf = resultado_velocidad_sin_conexion(
            "iperf3",
            "descarga_iperf3",
            "subida_iperf3",
        )

    resultado = {
        "timestamp": timestamp_medicion,
        "dispositivo": dispositivo,
        "ubicacion": ubicacion,
        "conexion_medicion": conexion_medicion or {
            "tipo": "Sin conexión",
            "interfaz": None,
            "ip_local": None,
            "ip_publica": None,
            "proveedor_detectado": "Desconocido",
            "proveedor_reconocido": False,
            "asn": None,
        },
        "proveedor_internet": proveedor_detectado,
        "icmp": resultado_icmp,
        "tcp": resultado_tcp,
        "http": resultado_http,
        "velocidad": {
            "ookla": velocidad_ookla,
            "iperf3": velocidad_iperf,
        },
        "sistema": medir_sistema(),
    }

    print(json.dumps(resultado, indent=4, ensure_ascii=False))

    guardar_ultimo_json(resultado, archivo_ultimo)
    guardar_jsonl(resultado, archivo_jsonl)
    guardar_csv(resultado, archivo_csv)
    publicar_mqtt(resultado)

    print("\nResultados guardados y publicados correctamente.")


if __name__ == "__main__":
    main()
