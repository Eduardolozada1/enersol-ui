import { useEffect, useId, useState } from "react";
import { cn } from "./cn";
import { mobileMenuItemClass } from "./MobileMenu";
import { Button, Modal } from "./primitives";

// «💡 Mejoras»: el botón al lado del nombre del usuario en todos los módulos (pedido de Eduardo
// 2026-09-16). Manda tipo, descripción, la pantalla actual y capturas opcionales (hasta 5 desde el
// 21/12/2026, mejora de Carlos Laime: «que se puedan enviar más de un archivo por mensaje»). El
// paquete no conoce la API: el Hub la manda directo y cada módulo a su backend, que la reenvía al Hub.

export type SugerenciaTipo = "mejora" | "error";

/** Una captura más, además de la primera (`captura_*`). */
export type SugerenciaAdjunto = {
  /** data URL («data:image/png;base64,…»). */
  b64: string;
  nombre: string | null;
  tipo: string | null;
};

/** Lo que espera `POST /sugerencias` (Hub y módulos). La primera captura va en `captura_*`, como
 *  siempre (así un servidor que todavía no conoce `adjuntos` la guarda igual); las demás, en `adjuntos`. */
export type SugerenciaPayload = {
  tipo: SugerenciaTipo;
  descripcion: string;
  /** Pantalla desde donde se mandó (pathname + search). */
  url: string;
  /** data URL («data:image/png;base64,…») o null. */
  captura_b64: string | null;
  captura_nombre: string | null;
  captura_tipo: string | null;
  /** De la segunda captura en adelante (hasta `SUGERENCIA_MAX_ARCHIVOS - 1`). */
  adjuntos: SugerenciaAdjunto[];
};

/** Tope de cada captura: 4 MB (el Hub rechaza lo que pase de ahí). */
export const SUGERENCIA_MAX_BYTES = 4 * 1024 * 1024;
/** Cuántas capturas por mensaje. */
export const SUGERENCIA_MAX_ARCHIVOS = 5;
/** Tope de todas las capturas juntas: 10 MB (el Hub rechaza lo que pase de ahí). */
export const SUGERENCIA_MAX_TOTAL = 10 * 1024 * 1024;
/** Formatos de captura que acepta el Hub. */
export const SUGERENCIA_TIPOS_CAPTURA = ["image/png", "image/jpeg", "image/webp"] as const;
const MINIMO_DESCRIPCION = 5;

type ArchivoAValidar = { size: number; type?: string; name?: string };

const mbTexto = (bytes: number) => String(Math.round((bytes / (1024 * 1024)) * 10) / 10).replace(".", ",");

/** Valida antes de mandar. Devuelve el mensaje de error (en español) o null si está bien.
 *  Acepta una captura (`captura`, como antes) o varias (`capturas`). */
export function validarSugerencia(
  datos: { descripcion: string; captura?: ArchivoAValidar | null; capturas?: ArchivoAValidar[] | null },
  maxBytes: number = SUGERENCIA_MAX_BYTES,
): string | null {
  if (datos.descripcion.trim().length < MINIMO_DESCRIPCION) {
    return `Contanos un poco más (mínimo ${MINIMO_DESCRIPCION} caracteres).`;
  }
  const lista = [...(datos.captura ? [datos.captura] : []), ...(datos.capturas ?? [])];
  if (lista.length > SUGERENCIA_MAX_ARCHIVOS) {
    return `Hasta ${SUGERENCIA_MAX_ARCHIVOS} capturas por mensaje.`;
  }
  const varias = lista.length > 1;
  for (const c of lista) {
    const cual = varias && c.name ? `«${c.name}»` : "La captura";
    if (c.type && !(SUGERENCIA_TIPOS_CAPTURA as readonly string[]).includes(c.type)) {
      return `${cual} tiene que ser una imagen PNG, JPG o WEBP.`;
    }
    if (c.size > maxBytes) {
      return `${cual} pesa más de ${mbTexto(maxBytes)} MB.`;
    }
  }
  if (varias && lista.reduce((t, c) => t + c.size, 0) > SUGERENCIA_MAX_TOTAL) {
    return `Las capturas juntas pesan más de ${mbTexto(SUGERENCIA_MAX_TOTAL)} MB.`;
  }
  return null;
}

type Portapapeles = { files?: ArrayLike<File> | null; types?: readonly string[] | null } | null | undefined;

/** Las imágenes que trae el portapapeles (captura de pantalla con «Impr Pant» o Win + Shift + S, o una
 *  imagen copiada). El navegador las llama a todas «image.png»: se numeran desde `desde` para distinguirlas.
 *  Vacío si se pegó texto, también el de Excel o Word, que viene con su foto: ese sigue su camino normal al
 *  cuadro de descripción. */
export function imagenesPegadas(portapapeles: Portapapeles, desde = 1): File[] {
  if (portapapeles?.types?.includes("text/plain")) return [];
  return Array.from(portapapeles?.files ?? [])
    .filter((f) => (SUGERENCIA_TIPOS_CAPTURA as readonly string[]).includes(f.type))
    .map((f, i) => {
      const extension = f.type === "image/jpeg" ? "jpg" : f.type.replace("image/", "");
      return new File([f], `Captura pegada ${desde + i}.${extension}`, { type: f.type });
    });
}

function leerComoBase64(f: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(new Error("No se pudo leer la imagen."));
    r.readAsDataURL(f);
  });
}

function pantallaActual(): string {
  return typeof window !== "undefined" ? window.location.pathname + window.location.search : "/";
}

const mensajeDe = (e: unknown) =>
  e instanceof Error && e.message ? e.message : typeof e === "string" && e ? e : "No se pudo enviar. Probá de nuevo.";

export type SugerenciaEnviar = (payload: SugerenciaPayload) => unknown;

/** Botón «💡 Mejoras» + su modal. `variante="boton"` va en el encabezado de escritorio;
 *  `variante="menu"` es la fila del menú ☰ del celular («💡 Mejoras y errores», 48 px). */
export function SugerenciaBoton({
  onEnviar,
  variante = "boton",
  className,
  textoGracias,
  maxBytes,
}: {
  /** Manda el payload a la API del módulo. Si la promesa falla, su `message` se muestra. */
  onEnviar: SugerenciaEnviar;
  variante?: "boton" | "menu";
  className?: string;
  textoGracias?: string;
  maxBytes?: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Mandar una mejora o reportar un error"
        aria-haspopup="dialog"
        className={cn(
          variante === "menu"
            ? mobileMenuItemClass()
            : "inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-line px-2 py-1 text-[12px] font-medium text-subtle transition-colors hover:border-brand hover:text-brand-fg [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:px-3",
          className,
        )}
      >
        <span aria-hidden>💡</span> {variante === "menu" ? "Mejoras y errores" : "Mejoras"}
      </button>
      <SugerenciaModal
        open={open}
        onClose={() => setOpen(false)}
        onEnviar={onEnviar}
        textoGracias={textoGracias}
        maxBytes={maxBytes}
      />
    </>
  );
}

/** El formulario de «Mejoras y errores» suelto (para abrirlo desde otro lado, p. ej. una fila
 *  del menú ☰ que cierra el menú antes de abrirlo). */
export function SugerenciaModal({
  open = true,
  onClose,
  onEnviar,
  textoGracias = "¡Gracias! Quedó registrado y le llega al equipo por correo.",
  maxBytes = SUGERENCIA_MAX_BYTES,
  url,
}: {
  open?: boolean;
  onClose: () => void;
  onEnviar: SugerenciaEnviar;
  textoGracias?: string;
  maxBytes?: number;
  /** Pantalla que se informa (por defecto la actual: pathname + search). */
  url?: string;
}) {
  const [tipo, setTipo] = useState<SugerenciaTipo>("mejora");
  const [descripcion, setDescripcion] = useState("");
  const [archivos, setArchivos] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState(false);
  const idTexto = useId();
  const idArchivo = useId();

  // Cada vez que se abre arranca limpio.
  useEffect(() => {
    if (!open) return;
    setTipo("mejora");
    setDescripcion("");
    setArchivos([]);
    setError(null);
    setListo(false);
    setBusy(false);
  }, [open]);

  /** Se suman a las ya elegidas, hasta el tope. */
  function sumar(nuevas: File[]) {
    const todos = [...archivos, ...nuevas];
    setArchivos(todos.slice(0, SUGERENCIA_MAX_ARCHIVOS));
    setError(
      todos.length > SUGERENCIA_MAX_ARCHIVOS
        ? `Hasta ${SUGERENCIA_MAX_ARCHIVOS} capturas por mensaje: quedaron las primeras ${SUGERENCIA_MAX_ARCHIVOS}.`
        : null,
    );
  }

  // Ctrl+V con una captura, esté donde esté el cursor (pedido de Robert Valencia, 25/12/2026).
  useEffect(() => {
    if (!open || listo || busy) return;
    const alPegar = (e: ClipboardEvent) => {
      const imagenes = imagenesPegadas(e.clipboardData, archivos.length + 1);
      if (!imagenes.length) return;
      e.preventDefault();
      sumar(imagenes);
    };
    document.addEventListener("paste", alPegar);
    return () => document.removeEventListener("paste", alPegar);
  }, [open, listo, busy, archivos]);

  async function enviar() {
    if (busy) return;
    const problema = validarSugerencia({ descripcion, capturas: archivos }, maxBytes);
    if (problema) {
      setError(problema);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const leidas = await Promise.all(archivos.map(leerComoBase64));
      const [primera, ...demas] = archivos;
      await onEnviar({
        tipo,
        descripcion: descripcion.trim(),
        url: url ?? pantallaActual(),
        captura_b64: leidas[0] ?? null,
        captura_nombre: primera?.name ?? null,
        captura_tipo: primera?.type || null,
        adjuntos: demas.map((f, i) => ({ b64: leidas[i + 1], nombre: f.name || null, tipo: f.type || null })),
      });
      setListo(true);
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Mejoras y errores">
      {listo ? (
        <div className="space-y-4" role="status">
          <p className="text-[14px] text-ink">{textoGracias}</p>
          <div className="flex justify-end">
            <Button onClick={onClose}>Cerrar</Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-[12px] text-subtle">
            Contá qué mejorarías o qué no funcionó. Se manda con tu nombre y la pantalla en la que estás.
          </p>
          <div className="flex gap-2" role="group" aria-label="Tipo">
            {(["mejora", "error"] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={tipo === t}
                onClick={() => setTipo(t)}
                className={cn(
                  "rounded-pill border px-3 py-1.5 text-[13px] [@media(pointer:coarse)]:min-h-[44px]",
                  tipo === t ? "border-brand bg-brand text-brand-on" : "border-line bg-white text-ink hover:bg-neutro-50",
                )}
              >
                {t === "mejora" ? "💡 Mejora" : "🐞 Error"}
              </button>
            ))}
          </div>
          <div>
            <label htmlFor={idTexto} className="sr-only">
              {tipo === "error" ? "Qué pasó" : "Qué mejorarías"}
            </label>
            <textarea
              id={idTexto}
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              rows={5}
              placeholder={tipo === "error" ? "Qué hiciste, qué esperabas y qué pasó…" : "Qué te gustaría que haga o cambie…"}
              className="w-full rounded-md border border-neutro-500 px-3 py-2 text-[16px] text-ink placeholder:text-neutro-700 focus:outline-none focus:ring-2 focus:ring-brand-ring sm:text-[14px]"
            />
          </div>
          <div>
            <label htmlFor={idArchivo} className="block text-[13px] text-ink">
              Capturas de pantalla (opcional)
            </label>
            {archivos.length < SUGERENCIA_MAX_ARCHIVOS && (
              <input
                id={idArchivo}
                type="file"
                multiple
                accept={SUGERENCIA_TIPOS_CAPTURA.join(",")}
                className="mt-1 block w-full text-[13px] text-subtle sm:text-[12px]"
                onChange={(e) => {
                  sumar(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
            )}
            {archivos.length > 0 && (
              <ul className="mt-2 space-y-1" aria-label="Capturas elegidas">
                {archivos.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 rounded-md border border-line px-2 py-1 text-[13px] text-ink">
                    <span className="min-w-0 truncate">{f.name || `Captura ${i + 1}`}</span>
                    <button
                      type="button"
                      onClick={() => setArchivos((antes) => antes.filter((_, j) => j !== i))}
                      className="shrink-0 text-[12px] font-medium text-subtle hover:text-brand-fg [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:px-2"
                      aria-label={`Quitar ${f.name || `captura ${i + 1}`}`}
                    >
                      Quitar
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-1 text-[12px] text-subtle sm:text-[11px]">
              Podés pegarlas con Ctrl+V. Hasta {SUGERENCIA_MAX_ARCHIVOS} imágenes PNG, JPG o WEBP, de hasta {Math.round(maxBytes / (1024 * 1024))} MB cada una.
            </p>
          </div>
          {error && (
            <p role="alert" className="text-[13px] text-rojo-600">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button onClick={enviar} disabled={busy}>
              {busy ? "Enviando…" : "Enviar"}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
