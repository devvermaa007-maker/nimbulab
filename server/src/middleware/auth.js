import jwt from 'jsonwebtoken';
import { forbidden, unauthorized } from '../utils/errors.js';

export function signToken(user, secret) {
  return jwt.sign(
    {
      sub: user.id,
      tenantId: user.tenantId,
      role: user.role,
      email: user.email,
      name: user.name,
    },
    secret,
    { expiresIn: '24h' }
  );
}

export function requireAuth(secret) {
  return (req, _res, next) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) return next(unauthorized('Missing Bearer token.'));
    try {
      const payload = jwt.verify(token, secret);
      req.user = {
        id: payload.sub,
        tenantId: payload.tenantId,
        role: payload.role,
        email: payload.email,
        name: payload.name,
      };
      return next();
    } catch {
      return next(unauthorized('Invalid or expired session token.'));
    }
  };
}

export function requireAdmin(req, _res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return next(forbidden('Administrator privileges required.'));
  }
  return next();
}
