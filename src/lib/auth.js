import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import config from "../config.js";

// ── Celular ─────────────────────────────────────────────────
// Normaliza a dígitos, quitando ceros a la izquierda.
// Ej.: "11 5320-4010" -> "1153204010"; "+54 9 11 5320-4010" -> "5491153204010".
export function normalizePhone(raw) {
  return String(raw || "").replace(/\D/g, "").replace(/^0+/, "");
}

// ── PIN ─────────────────────────────────────────────────────
// Genera un PIN numérico aleatorio y seguro (por defecto 6 dígitos).
export function generatePin(length = 6) {
  const max = 10 ** length;
  return crypto.randomInt(0, max).toString().padStart(length, "0");
}

export function hashPin(pin) {
  return bcrypt.hash(String(pin), 10);
}

export function verifyPin(pin, hash) {
  return bcrypt.compare(String(pin), hash);
}

// ── JWT ─────────────────────────────────────────────────────
export function signToken(user) {
  return jwt.sign(
    { sub: String(user.id), role: user.role, phone: user.phone },
    config.jwtSecret,
    { expiresIn: config.jwtExpires },
  );
}

export function verifyToken(token) {
  return jwt.verify(token, config.jwtSecret);
}

// Nombre de la cookie de sesión.
export const AUTH_COOKIE = "gymcontrol_token";
