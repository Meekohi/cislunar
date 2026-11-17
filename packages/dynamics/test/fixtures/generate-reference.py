"""Optional fixture regeneration; not required by npm test.
Run with an environment containing NumPy and SciPy. No network access.
The ODE and DOP853 integrator are independent of the JavaScript implementation.
"""
import json
from pathlib import Path
import numpy as np
import scipy
from scipy.integrate import solve_ivp

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
inputs = [
    ('earth-moon', HERE / 'jpl-earth-moon-halo.json'),
    ('sun-earth', ROOT / 'research/data/jpl-sun-earth-l1-halo.json'),
]
result = {'method': 'scipy.integrate.solve_ivp DOP853', 'scipy_version': scipy.__version__,
          'rtol': 3e-14, 'atol': 1e-15, 'max_step': 0.02, 'cases': []}
for name, path in inputs:
    catalog = json.loads(path.read_text())
    record = dict(zip(catalog['fields'], map(float, catalog['data'][0])))
    mu = float(catalog['system']['mass_ratio'])
    initial = [record[k] for k in ['x', 'y', 'z', 'vx', 'vy', 'vz']]
    def rhs(t, state):
        r, v = state[:3], state[3:]
        d1 = r - np.array([-mu, 0., 0.])
        d2 = r - np.array([1.-mu, 0., 0.])
        gravity = -(1.-mu)*d1/np.linalg.norm(d1)**3 - mu*d2/np.linalg.norm(d2)**3
        rotating = np.array([r[0]+2*v[1], r[1]-2*v[0], 0.])
        return np.concatenate((v, gravity+rotating))
    times = [0., 0.123, 0.57, 1.1, 1.9, record['period']]
    solution = solve_ivp(rhs, (0, record['period']), initial, method='DOP853',
                         t_eval=times, rtol=result['rtol'], atol=result['atol'], max_step=result['max_step'])
    assert solution.success, solution.message
    result['cases'].append({'name': name, 'mu': mu, 'initialState': initial,
                            'times': times, 'states': solution.y.T.tolist()})
(HERE / 'dop853-reference.json').write_text(json.dumps(result, indent=2)+'\n')
print('Wrote independent DOP853 reference trajectories')
