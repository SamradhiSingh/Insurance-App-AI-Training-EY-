const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'change-this-secret-in-production';
// GST by insurance type. Individual health & life policies are GST-exempt
// from 22 Sep 2025 (Dept. of Financial Services). Motor insurance stays at 18%.
const GST_RATES = { health: 0, life: 0, vehicle: 0.18 };

function signToken(user) {
  return jwt.sign({ id: user.id, role: user.role, name: user.name }, JWT_SECRET, { expiresIn: '7d' });
}

// Verifies the JWT in the Authorization header
function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Login required' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Session expired, please log in again' });
  }
}

// Like auth, but lets logged-out requests through (req.user stays undefined)
function optionalAuth(req, res, next) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    try { req.user = jwt.verify(header.slice(7), JWT_SECRET); } catch { /* treat as logged out */ }
  }
  next();
}

function adminOnly(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Admin access only' });
  next();
}

/**
 * Premium = (sumInsured / 1000) * rate * riskFactor, then + GST (rate depends on insurance type).
 * Risk factor depends on the insurance type.
 */
function calculatePremium(product, sumInsured, details = {}) {
  const sum = Number(sumInsured);
  if (!sum || sum < product.min_sum || sum > product.max_sum) {
    throw new Error(`Sum insured must be between ₹${product.min_sum.toLocaleString('en-IN')} and ₹${product.max_sum.toLocaleString('en-IN')}`);
  }

  let factor = 1;
  const breakdown = [];

  if (product.type === 'health' || product.type === 'life') {
    const age = Number(details.age);
    if (!age || age < 18 || age > 80) throw new Error('Age must be between 18 and 80');
    if (age <= 30) factor = 1;
    else if (age <= 45) factor = 1.3;
    else if (age <= 60) factor = 1.8;
    else factor = 2.5;
    breakdown.push(`Age factor (${age} yrs): x${factor}`);
    if (details.smoker === true || details.smoker === 'true') {
      factor *= 1.4;
      breakdown.push('Smoker loading: x1.4');
    }
    if (product.type === 'health' && Number(details.members) > 1) {
      const m = Math.min(Number(details.members), 6);
      const famFactor = 1 + (m - 1) * 0.35;
      factor *= famFactor;
      breakdown.push(`Family members (${m}): x${famFactor.toFixed(2)}`);
    }
  }

  if (product.type === 'vehicle') {
    const vAge = Number(details.vehicleAge ?? 0);
    if (vAge < 0 || vAge > 15) throw new Error('Vehicle age must be between 0 and 15 years');
    if (!details.registrationNumber) throw new Error('Vehicle registration number is required');
    factor = vAge <= 1 ? 1 : vAge <= 5 ? 1.15 : vAge <= 10 ? 1.35 : 1.6;
    breakdown.push(`Vehicle age factor (${vAge} yrs): x${factor}`);
  }

  const years = product.duration_months / 12;
  const base = (sum / 1000) * product.rate_per_thousand * factor * (product.type === 'life' ? 1 : years);
  const gstRate = GST_RATES[product.type] ?? 0.18;
  const gst = base * gstRate;
  const round = (n) => Math.round(n * 100) / 100;
  return {
    basePremium: round(base),
    gst: round(gst),
    gstRate,
    totalPremium: round(base + gst),
    breakdown,
    note: product.type === 'life' ? 'Yearly premium' : `For ${product.duration_months} months`,
  };
}

function genNumber(prefix) {
  return `${prefix}-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
}

function addMonths(date, months) {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

module.exports = { signToken, auth, optionalAuth, adminOnly, calculatePremium, genNumber, addMonths };
