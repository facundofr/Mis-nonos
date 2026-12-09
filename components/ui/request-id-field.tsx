"use client";

import { useEffect, useRef } from "react";

/**
 * Campo oculto con un id único por formulario abierto (B2 de la auditoría).
 * Si la red se corta después de guardar y la persona vuelve a tocar
 * «Guardar», el servidor reconoce el mismo id y no duplica el registro.
 * Se genera al montar (no en el servidor) para no chocar con la hidratación;
 * después de guardar, la página redirige y el formulario nuevo trae otro id.
 */
export function RequestIdField() {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (input.current && !input.current.value) input.current.value = crypto.randomUUID();
  }, []);
  return <input ref={input} type="hidden" name="clientRequestId" defaultValue="" />;
}
