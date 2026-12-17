import json
import os
from datetime import datetime, timezone

import paho.mqtt.client as mqtt
import requests

MQTT_BROKER = os.getenv("MQTT_BROKER", "localhost")
MQTT_PORT = int(os.getenv("MQTT_PORT", "1883"))
MQTT_TOPIC = os.getenv("MQTT_TOPIC", "nexora/demo/raspi01/mediciones")

INFLUX_URL = os.getenv("INFLUX_HOST", "http://localhost:8181")
INFLUX_DATABASE = "sonda_att"
INFLUX_TOKEN = os.getenv("INFLUXDB3_AUTH_TOKEN")

if not INFLUX_TOKEN:
    raise RuntimeError(
        "Falta la variable de entorno INFLUXDB3_AUTH_TOKEN."
    )


def escapar_tag(valor):
    return (
        str(valor)
        .replace("\\", "\\\\")
        .replace(" ", "\\ ")
        .replace(",", "\\,")
        .replace("=", "\\=")
    )


def escapar_string_field(valor):
    return str(valor).replace("\\", "\\\\").replace('"', '\\"')


def agregar_numero(campos, nombre, valor):
    if valor is None or valor == "":
        return
    try:
        campos.append(f"{nombre}={float(valor)}")
    except (TypeError, ValueError):
        pass


def agregar_string(campos, nombre, valor):
    if valor is None or valor == "":
        return
    campos.append(f'{nombre}="{escapar_string_field(valor)}"')


def agregar_booleano(campos, nombre, valor):
    if valor is None:
        return

    if isinstance(valor, str):
        texto = valor.strip().lower()
        if texto in ("true", "1", "si", "sí", "yes"):
            valor = True
        elif texto in ("false", "0", "no"):
            valor = False
        else:
            return

    campos.append(f"{nombre}={'true' if bool(valor) else 'false'}")


def timestamp_epoch_segundos(timestamp_iso):
    try:
        fecha = datetime.fromisoformat(str(timestamp_iso).replace("Z", "+00:00"))
        if fecha.tzinfo is None:
            fecha = fecha.replace(tzinfo=timezone.utc)
        return int(fecha.timestamp())
    except Exception:
        return int(datetime.now(timezone.utc).timestamp())


def construir_line_protocol(payload):
    dispositivo = payload.get("dispositivo", "raspi01")
    ubicacion = payload.get("ubicacion", "desconocida")

    icmp = payload.get("icmp", {}) or {}
    tcp = payload.get("tcp", {}) or {}
    http = payload.get("http", {}) or {}
    sistema = payload.get("sistema", {}) or {}
    velocidad = payload.get("velocidad", {}) or {}
    conexion = payload.get("conexion_medicion", {}) or {}
    proveedor_info = payload.get("proveedor_internet", {}) or {}

    iperf = velocidad.get("iperf3", {}) or {}
    ookla = velocidad.get("ookla", {}) or {}
    es_formato_dual = "iperf3" in velocidad or "ookla" in velocidad

    # Compatibilidad con el formato anterior.
    if not iperf and ("descarga" in velocidad or "subida" in velocidad):
        iperf = {
            "descarga": velocidad.get("descarga", {}) or {},
            "subida": velocidad.get("subida", {}) or {},
        }

    iperf_descarga = iperf.get("descarga", {}) or {}
    iperf_subida = iperf.get("subida", {}) or {}
    ookla_descarga = ookla.get("descarga", {}) or {}
    ookla_subida = ookla.get("subida", {}) or {}

    interfaz = (
        conexion.get("interfaz")
        or ookla_descarga.get("interfaz")
        or iperf_descarga.get("interfaz")
    )
    tipo_conexion = (
        conexion.get("tipo")
        or ookla_descarga.get("tipo_conexion")
        or iperf_descarga.get("tipo_conexion")
    )
    ip_local = (
        conexion.get("ip_local")
        or ookla_descarga.get("ip_local")
        or iperf_descarga.get("ip_local")
    )
    ip_publica = (
        conexion.get("ip_publica")
        or proveedor_info.get("ip_publica")
        or ookla_descarga.get("ip_publica")
    )
    proveedor_detectado = (
        conexion.get("proveedor_detectado")
        or proveedor_info.get("nombre")
        or ookla_descarga.get("proveedor_detectado")
    )
    proveedor_reconocido = conexion.get("proveedor_reconocido")
    if proveedor_reconocido is None:
        proveedor_reconocido = proveedor_info.get("detectado")

    asn = (
        conexion.get("asn")
        or proveedor_info.get("asn")
        or ookla_descarga.get("asn")
    )
    organizacion_ip = (
        proveedor_info.get("org")
        or ookla_descarga.get("organizacion_ip")
    )

    campos = []

    agregar_numero(campos, "latencia_promedio_ms", icmp.get("latencia_promedio_ms"))
    agregar_numero(campos, "jitter_ms", icmp.get("jitter_ms"))
    agregar_numero(campos, "perdida_porcentaje", icmp.get("perdida_porcentaje"))
    agregar_numero(campos, "tes_ms", tcp.get("tiempo_establecimiento_promedio_ms"))
    agregar_numero(campos, "tees_pct", tcp.get("tasa_exito_establecimiento_tcp_porcentaje"))
    agregar_numero(campos, "http_ms", http.get("tiempo_respuesta_promedio_ms"))

    # Contexto de red detectado por la sonda.
    agregar_string(campos, "interfaz_medicion", interfaz)
    agregar_string(campos, "tipo_conexion_medicion", tipo_conexion)
    agregar_string(campos, "ip_local", ip_local)
    agregar_string(campos, "ip_publica", ip_publica)
    agregar_string(campos, "proveedor_detectado", proveedor_detectado)
    agregar_booleano(campos, "proveedor_reconocido", proveedor_reconocido)
    agregar_string(campos, "asn", asn)
    agregar_string(campos, "organizacion_ip", organizacion_ip)

    # iperf3 -> AWS Ohio.
    agregar_numero(campos, "iperf_vb_mbps", iperf_descarga.get("velocidad_mbps"))
    agregar_numero(campos, "iperf_vs_mbps", iperf_subida.get("velocidad_mbps"))
    agregar_numero(campos, "iperf_retrans_descarga", iperf_descarga.get("retransmisiones"))
    agregar_numero(campos, "iperf_retrans_subida", iperf_subida.get("retransmisiones"))
    agregar_string(campos, "iperf_server", iperf_descarga.get("servidor") or iperf_subida.get("servidor"))

    # Ookla -> servidor del proveedor local detectado.
    agregar_numero(campos, "ookla_vb_mbps", ookla_descarga.get("velocidad_mbps"))
    agregar_numero(campos, "ookla_vs_mbps", ookla_subida.get("velocidad_mbps"))
    agregar_numero(campos, "ookla_latency_ms", ookla_descarga.get("latencia_servidor_ms"))
    agregar_numero(campos, "ookla_jitter_ms", ookla_descarga.get("jitter_servidor_ms"))
    agregar_numero(campos, "ookla_packet_loss", ookla_descarga.get("perdida_porcentaje"))
    agregar_string(campos, "ookla_server_id", ookla_descarga.get("servidor_id") or ookla_subida.get("servidor_id"))
    agregar_string(campos, "ookla_server_name", ookla_descarga.get("servidor") or ookla_subida.get("servidor"))
    agregar_string(
        campos,
        "ookla_isp",
        ookla_descarga.get("isp_reportado_ookla")
        or ookla_subida.get("isp_reportado_ookla")
        or ookla_descarga.get("isp")
        or ookla_subida.get("isp"),
    )
    agregar_string(
        campos,
        "ookla_modo_servidor",
        ookla_descarga.get("modo_seleccion_servidor")
        or ookla_subida.get("modo_seleccion_servidor"),
    )

    # Campos legacy del dashboard normativo.
    # En el nuevo formato dual, vb/vs corresponden SOLO a Ookla.
    # Si Ookla falla, queda sin dato en vez de sustituirse por iperf3.
    if es_formato_dual:
        vb_principal = ookla_descarga.get("velocidad_mbps")
        vs_principal = ookla_subida.get("velocidad_mbps")
        fuente_principal = (
            "ookla"
            if vb_principal is not None or vs_principal is not None
            else "sin_dato_ookla"
        )
    else:
        # Datos antiguos: conservar interpretación histórica.
        vb_principal = iperf_descarga.get("velocidad_mbps")
        vs_principal = iperf_subida.get("velocidad_mbps")
        fuente_principal = "iperf3_legacy"

    agregar_numero(campos, "vb_mbps", vb_principal)
    agregar_numero(campos, "vs_mbps", vs_principal)
    agregar_string(campos, "velocidad_fuente_principal", fuente_principal)

    agregar_numero(campos, "cpu_pct", sistema.get("cpu_porcentaje"))
    agregar_numero(campos, "mem_pct", sistema.get("memoria_porcentaje"))
    agregar_numero(campos, "disk_pct", sistema.get("disco_porcentaje"))

    if not campos:
        raise ValueError("El mensaje no contiene campos medibles.")

    tags = (
        f"dispositivo={escapar_tag(dispositivo)},"
        f"ubicacion={escapar_tag(ubicacion)}"
    )

    timestamp = timestamp_epoch_segundos(payload.get("timestamp"))
    return f"red_qos,{tags} {','.join(campos)} {timestamp}"


def enviar_influx(payload):
    line_protocol = construir_line_protocol(payload)

    url = (
        f"{INFLUX_URL}/api/v3/write_lp"
        f"?db={INFLUX_DATABASE}&precision=s"
    )

    headers = {
        "Authorization": f"Bearer {INFLUX_TOKEN}",
        "Content-Type": "text/plain; charset=utf-8",
    }

    respuesta = requests.post(
        url,
        headers=headers,
        data=line_protocol.encode("utf-8"),
        timeout=15,
    )

    if respuesta.status_code not in (200, 204):
        raise RuntimeError(
            f"InfluxDB respondió {respuesta.status_code}: {respuesta.text}"
        )

    conexion = payload.get("conexion_medicion", {}) or {}
    print(
        "Dato guardado en InfluxDB | "
        f"sonda={payload.get('dispositivo', 'raspi01')} | "
        f"proveedor={conexion.get('proveedor_detectado', 'desconocido')} | "
        f"interfaz={conexion.get('interfaz', 'desconocida')}"
    )


def on_connect(client, userdata, flags, rc):
    if rc == 0:
        print("Conectado al broker MQTT")
        client.subscribe(MQTT_TOPIC, qos=1)
        print(f"Suscrito a: {MQTT_TOPIC}")
    else:
        print(f"Error MQTT al conectar. Código: {rc}")


def on_message(client, userdata, msg):
    try:
        payload = json.loads(msg.payload.decode("utf-8"))
        enviar_influx(payload)
    except Exception as e:
        print(f"Error procesando mensaje MQTT: {e}")


def main():
    client = mqtt.Client(
        client_id="nexora_influx_subscriber",
        callback_api_version=mqtt.CallbackAPIVersion.VERSION1,
        clean_session=False,
    )
    client.on_connect = on_connect
    client.on_message = on_message

    client.connect(MQTT_BROKER, MQTT_PORT, 60)
    print("Subscriber Nexora iniciado")
    client.loop_forever()


if __name__ == "__main__":
    main()
