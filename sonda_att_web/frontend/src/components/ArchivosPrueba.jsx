import { useEffect, useState } from "react";

export default function ArchivosPrueba({ API_URL, token, user }) {
  const [archivo, setArchivo] = useState(null);
  const [archivos, setArchivos] = useState([]);
  const [mensaje, setMensaje] = useState("");
  const [cargando, setCargando] = useState(false);

  const esAdmin = user?.role === "admin";

  const authHeaders = {
    Authorization: `Bearer ${token}`,
  };

  const cargarArchivos = async () => {
    try {
      const res = await fetch(`${API_URL}/archivos/listar`, {
        headers: authHeaders,
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.detail || "No se pudieron cargar los archivos.");
      }

      setArchivos(data.archivos || []);
    } catch (error) {
      setMensaje(error.message);
    }
  };

  const subirArchivo = async () => {
    if (!archivo) {
      setMensaje("Selecciona un archivo primero.");
      return;
    }

    setCargando(true);
    setMensaje("");

    const formData = new FormData();
    formData.append("archivo", archivo);

    try {
      const res = await fetch(`${API_URL}/archivos/subir`, {
        method: "POST",
        headers: authHeaders,
        body: formData,
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.detail || "No se pudo subir el archivo.");
      }

      setMensaje("Archivo subido correctamente.");
      setArchivo(null);
      await cargarArchivos();
    } catch (error) {
      setMensaje(error.message);
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    if (token) {
      cargarArchivos();
    }
  }, [token]);

  if (!esAdmin) {
    return null;
  }

  return (
    <section className="card">
      <h2>Archivos de prueba</h2>
      <p>
        Sube archivos que la sonda podrá usar para medir velocidad de descarga y subida.
      </p>

      <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
        <input
          type="file"
          onChange={(e) => setArchivo(e.target.files?.[0] || null)}
        />

        <button onClick={subirArchivo} disabled={cargando}>
          {cargando ? "Subiendo..." : "Subir archivo"}
        </button>
      </div>

      {mensaje && <p style={{ marginTop: "10px" }}>{mensaje}</p>}

      <h3>Archivos disponibles</h3>

      {archivos.length === 0 ? (
        <p>No hay archivos cargados todavía.</p>
      ) : (
        <table style={{ width: "100%", marginTop: "10px", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={{ textAlign: "left" }}>Nombre</th>
              <th style={{ textAlign: "left" }}>Tamaño</th>
              <th style={{ textAlign: "left" }}>Endpoint de descarga</th>
            </tr>
          </thead>
          <tbody>
            {archivos.map((a) => (
              <tr key={a.nombre}>
                <td>{a.nombre}</td>
                <td>{a.tamano_mb ?? (a.tamano_bytes / 1024 / 1024).toFixed(2)} MB</td>
                <td>
                  <code>{`/archivos/descargar/${a.nombre}`}</code>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
