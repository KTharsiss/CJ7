"""Sugerencia del texto del CAPTCHA del CEJ con OCR local (ddddocr, sin red).

Copia de PruebaOCR/ocr.py (ver allí cómo se eligió y midió la configuración). La sugerencia solo
pre-rellena el campo de la web: el abogado la revisa y la envía él. Si ddddocr/OpenCV no están
instalados o algo falla, no hay sugerencia y todo sigue como antes.
"""
import base64
import logging
import threading
from collections import defaultdict

import cv2
import ddddocr
import numpy as np

CLASES = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"  # índice 0 de las probabilidades = "vacío" de CTC

# Colores de las letras en BGR (como los lee OpenCV): negro, blanco, rojo, verde, amarillo.
PALETA_LETRAS = np.array([[0, 0, 0], [255, 255, 255], [0, 0, 255], [0, 255, 0], [0, 255, 255]])
# Cómo se dibuja cada etiqueta en la imagen limpia: fondo -> blanco, letras blancas -> gris.
DIBUJO = np.array([[255, 255, 255], [0, 0, 0], [160, 160, 160],
                   [0, 0, 255], [0, 170, 0], [0, 170, 255]], np.uint8)
NEGRO = 1  # índice de la etiqueta negra (0 es el fondo)

# Letras que el modelo suele confundir con dígitos (y al revés).
A_DIGITO = str.maketrans({"O": "0", "D": "0", "Q": "0", "I": "1", "L": "1",
                          "Z": "2", "S": "5", "B": "8", "G": "6", "T": "7"})


# ---------------------------------------------------------------- preprocesado

def etiquetar(img_bgr: np.ndarray) -> np.ndarray:
    """Devuelve, por píxel, el índice del color de la paleta más cercano (0 = fondo).

    El fondo es el color más frecuente. Asignar cada píxel al color más cercano
    (en vez de usar un umbral) evita que las zonas apagadas de las letras rojas
    se confundan con el fondo rojo oscuro.
    """
    colores, cuentas = np.unique(img_bgr.reshape(-1, 3), axis=0, return_counts=True)
    paleta = np.vstack([colores[cuentas.argmax()].astype(int), PALETA_LETRAS])
    distancias = np.linalg.norm(img_bgr.astype(int)[:, :, None, :] - paleta[None, None], axis=3)
    etiquetas = distancias.argmin(axis=2)
    # El marco negro de 1-2 px del borde no es texto.
    etiquetas[:2, :] = etiquetas[-2:, :] = etiquetas[:, :2] = etiquetas[:, -2:] = 0
    return etiquetas


def limpiar(img_bgr: np.ndarray, escala: int = 5, quitar_linea: bool = False) -> np.ndarray:
    """Fondo blanco, cada letra en su color (para que letras de distinto color que
    se tocan no se fundan), ampliada y con margen. Opcionalmente borra la línea negra."""
    etiquetas = etiquetar(img_bgr)
    limpia = DIBUJO[etiquetas].copy()

    if quitar_linea:
        negro = (etiquetas == NEGRO).astype(np.uint8)
        # Las letras negras son gruesas y la línea es fina: una apertura 3x3 conserva solo lo grueso.
        grueso = cv2.morphologyEx(negro, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        linea = ((negro == 1) & (grueso == 0)).astype(np.uint8)
        limpia[linea == 1] = 255
        limpia = cv2.inpaint(limpia, linea, 2, cv2.INPAINT_TELEA)

    grande = cv2.resize(limpia, None, fx=escala, fy=escala, interpolation=cv2.INTER_NEAREST)
    return cv2.copyMakeBorder(grande, 10, 10, 10, 10, cv2.BORDER_CONSTANT, value=(255, 255, 255))


# ---------------------------------------------------------------- decodificación

def busqueda_ctc(probs: np.ndarray, longitudes=(3, 4), ancho: int = 16) -> dict:
    """Búsqueda en haz CTC sobre probabilidades (T x 37). Devuelve {texto: probabilidad}
    solo con textos cuya longitud está en `longitudes`."""
    probs = probs / np.clip(probs.sum(1, keepdims=True), 1e-9, None)
    haces = {(): (1.0, 0.0)}  # prefijo -> (p. de acabar en vacío, p. de acabar en carácter)
    for p in probs:
        candidatos = [c for c in np.argsort(-p)[:8] if c != 0]
        nuevos = defaultdict(lambda: [0.0, 0.0])
        for pref, (pb, pnb) in haces.items():
            nuevos[pref][0] += (pb + pnb) * p[0]
            for c in candidatos:
                if pref and pref[-1] == c:
                    nuevos[pref][1] += pnb * p[c]          # repetición sin vacío: mismo carácter
                    nuevos[pref + (c,)][1] += pb * p[c]    # repetición tras vacío: carácter nuevo
                elif len(pref) < max(longitudes):
                    nuevos[pref + (c,)][1] += (pb + pnb) * p[c]
        haces = dict(sorted(nuevos.items(), key=lambda kv: -sum(kv[1]))[:ancho])
    return {"".join(CLASES[c - 1] for c in pref): sum(v)
            for pref, v in haces.items() if len(pref) in longitudes}


def voraz_ctc(probs: np.ndarray) -> str:
    """Decodificación simple: carácter más probable por posición, sin repetir ni vacíos."""
    texto, anterior = [], -1
    for c in probs.argmax(1):
        if c != anterior and c != 0:
            texto.append(CLASES[c - 1])
        anterior = c
    return "".join(texto)


class LectorCaptcha:
    def __init__(self, longitudes=(3, 4)):
        self.longitudes = tuple(longitudes)
        self.modelos = {"normal": ddddocr.DdddOcr(show_ad=False),
                        "beta": ddddocr.DdddOcr(show_ad=False, beta=True)}
        self.mapas = {k: self._mapa_a_clases(m) for k, m in self.modelos.items()}

    @staticmethod
    def _mapa_a_clases(modelo) -> np.ndarray:
        """Matriz (caracteres del modelo x 37) que suma cada carácter a su clase A-Z/0-9."""
        blanco = cv2.imencode(".png", np.full((50, 130, 3), 255, np.uint8))[1].tobytes()
        charset = modelo.classification(blanco, probability=True)["charset"]
        mapa = np.zeros((len(charset), len(CLASES) + 1), np.float32)
        mapa[0, 0] = 1  # vacío de CTC
        for i, c in enumerate(charset[1:], 1):
            if c.isascii() and c.isalnum():
                mapa[i, 1 + CLASES.index(c.upper())] = 1
        return mapa

    def _probabilidades(self, modelo: str, img: np.ndarray) -> np.ndarray:
        png = cv2.imencode(".png", img)[1].tobytes()
        p = np.array(self.modelos[modelo].classification(png, probability=True)["probabilities"],
                     np.float32)[:, 0, :]
        return p @ self.mapas[modelo]

    def leer(self, img_bgr: np.ndarray) -> str:
        lecturas = [self._probabilidades("beta", limpiar(img_bgr)),
                    self._probabilidades("normal", img_bgr)]
        # La O y el 0 apenas se distinguen en estas imágenes: "R0I1" y "ROI1" suman
        # votos juntos y se devuelve la grafía que individualmente sea más probable.
        votos, mejor_grafia = defaultdict(float), {}
        for probs in lecturas:
            candidatos = busqueda_ctc(probs, self.longitudes)
            total = sum(candidatos.values()) or 1.0
            for texto, p in candidatos.items():
                clave = texto.replace("0", "O")
                votos[clave] += p / total
                if p / total > mejor_grafia.get(clave, ("", 0.0))[1]:
                    mejor_grafia[clave] = (texto, p / total)
        if votos:
            return mejor_grafia[max(votos, key=votos.get)][0]
        return voraz_ctc(lecturas[0])  # ningún candidato con longitud válida


# ---------------------------------------------------------------- uso desde el backend

_log = logging.getLogger(__name__)
_lector: "LectorCaptcha | None" = None
_lector_lock = threading.Lock()   # los modelos se cargan una vez; las lecturas van de una en una


def sugerir(data_url: "str | None") -> "str | None":
    """Texto probable del CAPTCHA a partir de su data URL (o base64 suelto). None si no se pudo leer."""
    global _lector
    if not data_url:
        return None
    try:
        crudo = base64.b64decode(data_url.split(",", 1)[-1])
        img = cv2.imdecode(np.frombuffer(crudo, np.uint8), cv2.IMREAD_COLOR)
        if img is None:
            return None
        with _lector_lock:
            if _lector is None:
                _lector = LectorCaptcha()
            texto = _lector.leer(img)
        return texto or None
    except Exception:  # el OCR es una ayuda: nunca debe tumbar la actualización
        _log.exception("No se pudo leer el CAPTCHA con OCR")
        return None
