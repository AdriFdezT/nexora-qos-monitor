from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
import json

# Integra este router en tu main.py con:
# from configuracion_backend_fastapi import router as configuracion_router
# app.include_router(configuracion_router)

router = APIRouter(prefix="/api/configuracion", tags=["configuracion"])
CONFIG_DIR = Path("config")
CONFIG_DIR.mkdir(exist_ok=True)


def leer_json(nombre_archivo: str, default: dict[str, Any]) -> dict[str, Any]:
    ruta = CONFIG_DIR / nombre_archivo
    if not ruta.exists():
        return default

    try:
        return json.loads(ruta.read_text(encoding="utf-8"))
    except Exception:
        return default


def guardar_json(nombre_archivo: str, datos: dict[str, Any]) -> dict[str, Any]:
    ruta = CONFIG_DIR / nombre_archivo
    ruta.write_text(json.dumps(datos, indent=2, ensure_ascii=False), encoding="utf-8")
    return datos


class ParametrosCumplimiento(BaseModel):
    latenciaMaximaMs: float = Field(100, ge=0)
    jitterMaximoMs: float = Field(30, ge=0)
    perdidaMaximaPct: float = Field(1, ge=0)
    descargaMinimaMbps: float = Field(80, ge=0)
    subidaMinimaMbps: float = Field(20, ge=0)
    umbralBuenoPct: float = Field(80, ge=0, le=100)
    umbralRegularPct: float = Field(50, ge=0, le=100)


class ConfiguracionSondaPlan(BaseModel):
    sonda: str = "raspi01"
    proveedor: str = "desconocido"
    ubicacion: str = "laboratorio"
    direccionReferencia: str = ""
    tipoConexion: str = "Fibra óptica"
    planDescargaMbps: float = Field(100, ge=0)
    planSubidaMbps: float = Field(20, ge=0)
    frecuenciaMedicionMin: int = Field(5, ge=1)
    servidorPrueba: str = ""
    observaciones: str = ""


PARAMETROS_DEFAULT = ParametrosCumplimiento().model_dump()
SONDA_PLAN_DEFAULT = ConfiguracionSondaPlan().model_dump()


@router.get("/parametros-cumplimiento")
def obtener_parametros_cumplimiento():
    return leer_json("parametros_cumplimiento.json", PARAMETROS_DEFAULT)


@router.put("/parametros-cumplimiento")
def actualizar_parametros_cumplimiento(parametros: ParametrosCumplimiento):
    if parametros.umbralRegularPct > parametros.umbralBuenoPct:
        raise HTTPException(
            status_code=400,
            detail="El umbral Regular no puede ser mayor que el umbral Bueno.",
        )

    return guardar_json("parametros_cumplimiento.json", parametros.model_dump())


@router.get("/sonda-plan")
def obtener_sonda_plan():
    return leer_json("sonda_plan.json", SONDA_PLAN_DEFAULT)


@router.put("/sonda-plan")
def actualizar_sonda_plan(configuracion: ConfiguracionSondaPlan):
    return guardar_json("sonda_plan.json", configuracion.model_dump())
