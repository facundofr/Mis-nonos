/*
 * Prueba de carga (E16 del roadmap; docs/runbooks/prueba-de-carga.md).
 *
 * Simula al personal de una residencia recorriendo las pantallas de todos
 * los días (Inicio, Pacientes, la ficha, Evoluciones, avisos, fichaje) con
 * pausas de 1 a 3 segundos entre pantalla y pantalla. Sube hasta 20
 * personas a la vez: varias veces lo que se espera en el piloto.
 *
 * Corre con k6 en Docker, SOLO contra staging, con la sesión que prepara
 * preparar-sesion.setup.ts (montada en /sesion). No escribe datos.
 */
import { check, sleep } from "k6";
import http from "k6/http";

const BASE_URL = __ENV.BASE_URL || "http://localhost:3401";
const session = JSON.parse(open(__ENV.SESION || "/sesion/sesion.json"));

if (/mis-nonos\.facundofr\.com/.test(BASE_URL)) {
  throw new Error("La prueba de carga no se corre contra producción.");
}

const maxVus = Number(__ENV.MAX_VUS || 20);

export const options = {
  scenarios: {
    personal: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "30s", target: Math.ceil(maxVus / 2) },
        { duration: "2m", target: Math.ceil(maxVus / 2) },
        { duration: "30s", target: maxVus },
        { duration: "1m", target: maxVus },
        { duration: "20s", target: 0 },
      ],
      gracefulRampDown: "10s",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    checks: ["rate>0.99"],
    "http_req_duration{tipo:pagina}": ["p(95)<1500"],
    "http_req_duration{tipo:salud}": ["p(95)<300"],
  },
  summaryTrendStats: ["avg", "med", "p(90)", "p(95)", "max"],
};

const PAGES = [
  ["inicio", "/inicio"],
  ["pacientes", "/pacientes"],
  ["ficha", `/pacientes/${session.residentId}`],
  ["ficha-evoluciones", `/pacientes/${session.residentId}?tab=evoluciones`],
  ["evoluciones", "/evoluciones"],
  ["notificaciones", "/notificaciones"],
  ["fichaje", "/fichaje"],
];

export default function recorrido() {
  const headers = { Cookie: session.cookie };
  for (const [name, path] of PAGES) {
    // Sin seguir redirecciones: si la sesión no vale, /ingresar cuenta como falla.
    const response = http.get(`${BASE_URL}${path}`, {
      headers,
      redirects: 0,
      tags: { tipo: "pagina", name },
    });
    check(response, { [`${name}: 200`]: (r) => r.status === 200 });
    sleep(1 + Math.random() * 2);
  }
  const ready = http.get(`${BASE_URL}/api/ready`, { tags: { tipo: "salud", name: "ready" } });
  check(ready, { "ready: 200": (r) => r.status === 200 });
  const landing = http.get(`${BASE_URL}/`, { tags: { tipo: "pagina", name: "landing" } });
  check(landing, { "landing: 200": (r) => r.status === 200 });
}
