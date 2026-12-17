# Nexora — Sistema de monitoreo de calidad de Internet fijo

Proyecto de grado de Ingeniería en Telecomunicaciones, Universidad del Valle (2026). Autor: Adrián Matías Fernández Torrico. Prototipo académico de medición activa desde el usuario final, como apoyo a la supervisión técnica; no es una herramienta homologada por la ATT.

## Arquitectura

Raspberry Pi → pruebas activas ICMP, TCP, HTTP, Ookla Speedtest e iperf3 → MQTT → subscriber Python → InfluxDB 3 Core → FastAPI → React/Vite. La sonda detecta proveedor e interfaz, registra resultados y conserva respaldo local. La interfaz incorpora perfiles, históricos, reportes, comparación de campañas y modo oscuro.

## Estructura

- `sonda/`: código recuperado de Raspberry Pi, incluido scheduler y lector de configuración.
- `backend/`: API FastAPI y dependencias del servidor. `configuracion_backend_fastapi.py` es un módulo adicional conservado del servidor, no se afirma que esté conectado a la API principal.
- `subscriber/`: recepción MQTT y escritura en InfluxDB.
- `frontend/`: código React 2.1, archivos públicos y lockfile de npm.
- `investigacion/`: scripts históricos de análisis de noviembre, no el pipeline final de ocho campañas. Los perfiles se proporcionan mediante configuración privada.

## Instalación orientativa (entorno de pruebas)

Se requiere Linux, Python 3, Node.js/npm, InfluxDB 3 Core con una base `sonda_att`, un broker MQTT y un servidor iperf3 accesible. Instalar la CLI oficial de Ookla Speedtest (ruta `/usr/bin/speedtest` en la sonda) conforme a sus condiciones de uso. Configurar el broker y servidor propios; la IP `192.0.2.10` es un ejemplo no operativo. No exponer el prototipo a Internet sin controles de seguridad adicionales.

### Backend

```sh
cd backend
python3 -m venv venv
. venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Completar token y contraseñas propios antes de ejecutar.
set -a; . ./.env; set +a
uvicorn app:app --host 127.0.0.1 --port 8000
```

### Subscriber

```sh
cd subscriber
python3 -m venv venv
. venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Completar token y broker.
set -a; . ./.env; set +a
python subscriber_influx.py
```

### Frontend

```sh
cd frontend
npm ci
npm run dev
# Para generar el build de producción:
npm run build
```

Vite redirige `/api` a FastAPI en el puerto 8000. En producción se necesita un proxy inverso equivalente (por ejemplo, Nginx). Los archivos de servicio y Nginx exactos de AWS no están incluidos en los paquetes recibidos.

### Sonda

```sh
cd sonda
python3 -m venv venv
. venv/bin/activate
pip install -r requirements.txt
cp config/settings.example.json config/settings.json
cp .env.example .env
# Configurar IP, API, credenciales y broker propios. Instalar iperf3 y Ookla.
set -a; . ./.env; set +a
python scheduler_cron.py
```

El scheduler ejecuta `main.py` y carga las variables locales. Para pruebas manuales, cargar `.env` antes de `python main.py`. Utilizar el mismo tópico MQTT en ambos extremos, con un broker privado y acceso restringido. El ping puede requerir permisos apropiados en Linux. La frecuencia nominal es 20 minutos. Las dependencias Python de la sonda se deducen de los imports, no son un `pip freeze` del dispositivo.

### Investigación

Los scripts requieren la base de datos y los perfiles privados, que no se publican. Ejecutar desde `backend/` con sus variables y entorno cargados; establecer `PYTHONPATH=.` y las variables `NEXORA_CAMPANAS` (IDs separados por coma), `NEXORA_PERFILES_FILE`, y, según corresponda, `NEXORA_SALIDA`, `NEXORA_INICIO_UTC` y `NEXORA_FIN_UTC`. Las exportaciones pueden contener información privada: no publicarlas sin anonimización.

## Procedencia y cambios para publicación

Fuente: paquetes `Nexora_Codigo_Final_AWS.tar.gz` y `Nexora_Codigo_Final_Raspberry.tar.gz`, extraídos de los equipos por el autor. Se conservaron los archivos principales de noviembre de 2026. No se incluyen credenciales, perfiles, registros históricos, binarios de pruebas, entornos virtuales ni copias antiguas. Se sustituyeron contraseñas de prueba por variables de entorno, se parametrizaron broker/tópico y host de InfluxDB, se reemplazó la IP de AWS y se ajustó la lectura del host del scheduler a la estructura vigente del JSON. Los identificadores privados de las campañas se sustituyeron por configuración externa. El código de análisis de noviembre no se presenta como el utilizado para las ocho campañas finales. La lógica central de medición y visualización se conserva; esta copia no es idéntica byte a byte al despliegue. Se verificó sintaxis Python; no se ejecutó la plataforma completa ni el build de React. Conservar los tar.gz originales de forma privada.
