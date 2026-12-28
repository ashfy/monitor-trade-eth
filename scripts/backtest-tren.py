# python3 scripts/backtest-tren.py <folder data>   Uji ikut tren harian, tanpa leverage (eksposur 1x).
import sys, datetime as d, math
D = sys.argv[1]; COST = 0.0007  # fee 0,05% + slippage 0,02% per perubahan posisi
day = lambda t: d.datetime.fromtimestamp(int(t)/1000, d.timezone.utc).date()

def load(s):
    k = [l.split(',') for l in open(f'{D}/{s}-1d.csv').read().split()]
    f = {}
    for l in open(f'{D}/{s}-fund.csv').read().split():
        t, r = l.split(','); f[day(t)] = f.get(day(t), 0) + float(r)
    dt = [day(r[0]) for r in k]
    return dt, *[[float(r[i]) for r in k] for i in (2, 3, 4)], [f.get(x, 0) for x in dt]

def donchian(n, m):
    def f(h, l, c):
        p, out = 0, []
        for i in range(len(c)):
            if i >= n:
                if c[i] > max(h[i-n:i]): p = 1
                elif c[i] < min(l[i-n:i]): p = -1
                elif p == 1 and c[i] < min(l[i-m:i]): p = 0
                elif p == -1 and c[i] > max(h[i-m:i]): p = 0
            out.append(p)
        return out
    return f
def sma(n):
    return lambda h, l, c: [0 if i < n else (1 if c[i] > sum(c[i-n+1:i+1])/n else -1) for i in range(len(c))]
def cross(a, b):
    return lambda h, l, c: [0 if i < b else (1 if sum(c[i-a+1:i+1])/a > sum(c[i-b+1:i+1])/b else -1) for i in range(len(c))]
def mom(n):
    return lambda h, l, c: [0 if i < n else (1 if c[i] > c[i-n] else -1) for i in range(len(c))]

S = {'Tembus 20 hari': donchian(20,10), 'Tembus 55 hari': donchian(55,20), 'Di atas rata2 50': sma(50), 'Di atas rata2 100': sma(100),
     'Di atas rata2 200': sma(200), 'Silang 20/100': cross(20,100), 'Momentum 30': mom(30), 'Momentum 90': mom(90)}

def run(s, sig, a, b, long_only):
    dt, h, l, c, f = s
    p = sig(h, l, c) if sig else [1]*len(c)
    if long_only: p = [max(x, 0) for x in p]
    eq = pk = 1; dd = 0; prev = 0; n = 0; rets = []; yr = {}
    for i in range(1, len(c)):
        if not (a <= dt[i] < b): continue
        q = p[i-1]                       # posisi diputuskan di penutupan kemarin
        r = q*(c[i]/c[i-1]-1) - q*f[i] - abs(q-prev)*COST
        if q != prev and q: n += 1
        prev = q; eq *= 1+r; pk = max(pk, eq); dd = max(dd, 1-eq/pk); rets.append(r)
        yr[dt[i].year] = yr.get(dt[i].year, 1)*(1+r)
    m = sum(rets)/len(rets); sd = math.sqrt(sum((x-m)**2 for x in rets)/len(rets)) or 1
    return eq-1, dd, m/sd*math.sqrt(365), n, yr

T1, T2, T3 = d.date(2020,8,1), d.date(2024,1,1), d.date(2026,12,27)
if __name__ == '__main__':
    for sym in ('ETHUSDT', 'BTCUSDT'):
        s = load(sym)
        print('\n', sym, '| 2020-23: hasil, turun terdalam, sharpe | 2024-26: hasil, turun terdalam, sharpe, jumlah posisi')
        for lo in (True, False):
            print(' ', 'BELI SAJA' if lo else 'DUA ARAH')
            for name, sig in ([('Beli & simpan', None)] if lo else []) + list(S.items()):
                x, y = run(s, sig, T1, T2, lo), run(s, sig, T2, T3, lo)
                print(f'   {name:18s} {x[0]:+8.0%} {x[1]:5.0%} {x[2]:5.2f} | {y[0]:+6.0%} {y[1]:5.0%} {y[2]:5.2f} {y[3]:4d}  ', {k: f'{v-1:+.0%}' for k, v in y[4].items()})
