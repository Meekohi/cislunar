"""Optional offline reference generation with NumPy/SciPy; never needed by npm test.
Uses an independent vector-gravity RHS and SciPy DOP853. No network access.
"""
import hashlib
import json
from pathlib import Path
import numpy as np
import scipy
from scipy.integrate import solve_ivp

HERE = Path(__file__).resolve().parent
SEED = HERE.parents[2] / 'scenarios/data/earth-moon-cycler-33.json'
seed = json.loads(SEED.read_text())
p, units = seed['published'], seed['normalization']
mu, x, period = p['mu'], p['x0'], p['periodTU']
vy = -np.sqrt(x*x + 2*((1-mu)/abs(x+mu) + mu/abs(x-1+mu)) - p['jacobi'])
state = np.array([x, 0, 0, 0, vy, 0])
centers = [np.array([-mu, 0, 0]), np.array([1-mu, 0, 0])]
omega = np.array([0, 0, 1])

def rhs(t, s):
    r, v = s[:3], s[3:]
    gravity = sum(-mass * (r-center) / np.linalg.norm(r-center)**3
                  for mass, center in zip([1-mu, mu], centers))
    return np.r_[v, gravity - 2*np.cross(omega, v) - np.cross(omega, np.cross(omega, r))]

def pericenter(center):
    def event(t, s): return np.dot(s[:3] - center, s[3:])
    event.direction = 1
    return event

rtol, atol, max_step = 3e-14, 1e-15, 0.01
solution = solve_ivp(rhs, (0, period), state, method='DOP853', rtol=rtol, atol=atol,
                     max_step=max_step, dense_output=True, events=[pericenter(c) for c in centers])
assert solution.success, solution.message
times = np.linspace(0, period, 33)
final = solution.y[:, -1]
result = {
    'method': 'scipy.integrate.solve_ivp DOP853 with independent vector-gravity equations',
    'scipyVersion': scipy.__version__, 'rtol': rtol, 'atol': atol, 'maxStep': max_step,
    'seedSha256': hashlib.sha256(SEED.read_bytes()).hexdigest(),
    'times': times.tolist(), 'states': solution.sol(times).T.tolist(),
    'positionClosureKm': float(np.linalg.norm(final[:3]-state[:3])*units['lengthKm']),
    'velocityClosureDUPerTU': float(np.linalg.norm(final[3:]-state[3:])),
    'closestApproaches': []
}
for i, name in enumerate(['Earth', 'Moon']):
    radii = np.linalg.norm(solution.y_events[i][:, :3] - centers[i], axis=1)*units['lengthKm']
    radius = units['primaryRadiusKm'] if i == 0 else units['secondaryRadiusKm']
    result['closestApproaches'].append({'body': name, 'times': solution.t_events[i].tolist(),
                                      'altitudesKm': (radii-radius).tolist()})
long_run = solve_ivp(rhs, (0, 4*period), state, method='DOP853', rtol=rtol, atol=atol,
                     max_step=max_step, t_eval=np.arange(1, 5)*period)
assert long_run.success, long_run.message
result['fourPeriodStates'] = long_run.y.T.tolist()
(HERE / 'cycler-33-reference.json').write_text(json.dumps(result, indent=2)+'\n')
print(json.dumps({k: v for k, v in result.items() if k not in ['times', 'states', 'fourPeriodStates']}, indent=2))
