# SCORCHLINE — Physics & Systems Mathematics Bible (`MATH_BIBLE.md`)

All equations use **SI units** (`m`, `kg`, `s`, `N`, `N·m`, `rad`, `W`) unless explicitly noted (e.g., `km/h = 3.6 × m/s`, `RPM = ω × 60 / 2π`). Every constant matches `docs/GAME_DESIGN.md`, `docs/ROUTE_ATLAS.md`, and `docs/PROGRESSION_ECONOMY.md`.

---

## 1. Coordinate System & Transform Conventions

**Global & Local Convention: Right-Handed Y-Up, `-Z` Forward** (native to Three.js & glTF 2.0 — zero handedness conversion!).

| Axis | World Meaning | Vehicle Local Meaning | Track Frame Meaning |
| :-: | --- | --- | --- |
| `+X` | East | Right side of chassis | `R` (right lateral, `d > 0`) |
| `+Y` | Up (gravity `g = (0, -9.81, 0)`) | Roof normal | `U` (surface up normal) |
| `-Z` | North (start-line heading at `P0`) | Nose / forward direction | `T` (forward tangent along travel) |

- **Cross-product identities (right-handed)**: `R = normalize(T × U)`, `U = normalize(R × T)`, `T = normalize(U × R)`.
- **Euler / Rotation**: Positive yaw (`+ψ` about `+Y`) turns **LEFT** (CCW looking from `+Y` down). Positive pitch (`+θ` about `+X`) raises the **nose** (`-Z` → `+Y`). Positive roll (`+φ` about `+Z`) rolls **counter-clockwise looking forward** — i.e., **LEFT side tilts DOWN, RIGHT side tilts UP**; note banking convention in §2.2 below uses exact `T`-aligned rotation.
- **Steer Input**: `steer = -1` (Left, `+ψ`), `steer = +1` (Right, `-ψ`).

---

## 2. Parametric Track Spline, Bishop Frame & Projection Solver

### 2.1 Centripetal Catmull-Rom Spline (`α = 0.5`)
Centripetal parameterization prevents cusps and self-intersection loops on uneven control-point spacing.

Given consecutive control points $P_{i-1}, P_i, P_{i+1}, P_{i+2} \in \mathbb{R}^5 = (x, y, z, \phi_{\text{bank}}, w_{\text{road}})$ (modulo $N$ for closed loops; clamped/extrapolated phantom endpoints for point-to-point routes):

$$t_0 = 0,\quad t_{k+1} = t_k + \max\!\left(\epsilon,\; \|P_{k+1}^{\text{xyz}} - P_k^{\text{xyz}}\|^{\alpha}\right),\quad \alpha = 0.5,\quad \epsilon = 10^{-4}$$

For normalized segment parameter $u \in [0, 1]$, let $t = t_1 + u(t_2 - t_1)$:

$$A_1 = \frac{t_1 - t}{t_1 - t_0}P_{i-1} + \frac{t - t_0}{t_1 - t_0}P_i,\quad A_2 = \frac{t_2 - t}{t_2 - t_1}P_i + \frac{t - t_1}{t_2 - t_1}P_{i+1},\quad A_3 = \frac{t_3 - t}{t_3 - t_2}P_{i+1} + \frac{t - t_2}{t_3 - t_2}P_{i+2}$$
$$B_1 = \frac{t_2 - t}{t_2 - t_0}A_1 + \frac{t - t_0}{t_2 - t_0}A_2,\quad B_2 = \frac{t_3 - t}{t_3 - t_1}A_2 + \frac{t - t_1}{t_3 - t_1}A_3$$
$$C(t) = \frac{t_2 - t}{t_2 - t_1}B_1 + \frac{t - t_1}{t_2 - t_1}B_2$$

### 2.2 Arc-Length Lookup Table (LUT) & Twist-Free Bishop Frame
Sample each spline segment at `SUB = 24` uniform $u$ steps (yielding $M = 24N$ dense samples, ~312–360 samples per route) and build monotonic cumulative arc length $s_k$:

$$s_0 = 0,\qquad s_k = s_{k-1} + \|C_k^{\text{xyz}} - C_{k-1}^{\text{xyz}}\|,\qquad L = s_M$$

Query `sampleAtS(s)` wraps $s \leftarrow ((s \bmod L) + L) \bmod L$ for closed loops, binary-searches $s_k \le s \le s_{k+1}$ in $O(\log M)$, and linearly interpolates position, tangent, banking, width, and surface ID.

**Twist-Free Bishop Frame (Parallel Transport)** avoids Frenet frame flips at inflection points:
1. Initialize $T_0 = \text{normalize}(C_1 - C_0)$, world-up hint $W = (0, 1, 0)$, $R_0 = \text{normalize}(T_0 \times W)$, $U_0 = \text{normalize}(R_0 \times T_0)$.
2. For $k = 1 \dots M$:
   - Let $T_k = \text{normalize}(C_{k+1} - C_{k-1})$.
   - Rotation axis $a = T_{k-1} \times T_k$, angle $\beta = \arccos(\text{clamp}(T_{k-1} \cdot T_k, -1, 1))$.
   - If $\|a\| > 10^{-6}$, rotate $U_{k-1}$ around $\hat{a} = a/\|a\|$ via Rodrigues' formula to get $U_k$; else $U_k = U_{k-1}$.
   - Re-orthonormalize: $U_k \leftarrow \text{normalize}(U_k - (U_k \cdot T_k)T_k)$, $R_k = \text{normalize}(T_k \times U_k)$.
3. **Closed-loop holonomy correction**: measure twist error $\theta_{\text{err}} = \text{atan2}(U_M \cdot R_0, U_M \cdot U_0)$ and subtract linearly $\theta_{\text{err}} \cdot (s_k / L)$ around $T_k$ so seam `s = L` matches `s = 0` to machine precision!
4. **Apply banking angle $\phi(s)$** (positive $\phi > 0$ banks a **RIGHT-hand turn**: left edge UP, right edge DOWN, $U'$ leans toward $+R$):
   $$U'(s) = U(s)\cos\phi + R(s)\sin\phi,\qquad R'(s) = R(s)\cos\phi - U(s)\sin\phi$$
   Verify: $T \times U' = R'$, $\|U'\| = \|R'\| = 1$, $U' \cdot R' = 0$.
5. **Road width & surface zones**: width $W(s)$ interpolated directly from spline channel 5; surface type enum (`asphalt | cracked_asphalt | salt_flat | red_dirt | sand | concrete | steel_grate | red_mud | stone_cobble`) looked up from ordered route interval table `[sStart, sEnd, surfaceId]`.
6. **Curvature & horizontal turn radius**: signed curvature in XZ plane via 3-point Menger formula:
   $$\kappa_{xz} = \frac{2\big((x_b - x_a)(z_c - z_a) - (z_b - z_a)(x_c - x_a)\big)}{\|ab\|\,\|bc\|\,\|ca\|},\qquad R_{\text{turn}} = \frac{1}{\max(|\kappa_{xz}|, 10^{-5})}$$

### 2.3 Projection Solver (`worldPos → spline`)
Fast two-stage solver (cached hint `lastS` per vehicle keeps runtime $O(1)$ amortized):
1. **Local window search**: scan LUT samples within `±120 m` of `lastS` (full LUT scan if distance > `45 m`, e.g., on spawn or big jump), pick nearest index $k^*$.
2. **Continuous refinement**: project $\Delta p = p - C_{k^*}$ onto $T_{k^*}$ clamped to neighbor segment bounds (2 Gauss-Newton iterations):
   $$s^* = s_{k^*} + \text{clamp}(\Delta p \cdot T_{k^*}, -\Delta s_{\text{prev}}, +\Delta s_{\text{next}})$$
3. **Output frame**:
   - Lateral offset: $d = (p - C(s^*)) \cdot R'(s^*)$ (`|d| <= W/2` = on-road; `W/2 < |d| <= W/2 + W_shoulder` = shoulder/off-road).
   - Vertical clearance: $h = (p - C(s^*)) \cdot U'(s^*)$.
   - Surface slope grade: $\text{grade} = T_y / \max(\sqrt{T_x^2 + T_z^2}, 10^{-4})$.

### 2.4 Barrier Reflection Impulse & Off-Road Decay
Outer guardrail sits at $|d| = d_{\max} = W(s)/2 + W_{\text{shoulder}}$ (default $W_{\text{shoulder}} = 3.5\,\text{m}$ on canyons, $12.0\,\text{m}$ open flats).
When $|d| > d_{\max}$:
1. Inward barrier normal: $n = -\text{sign}(d)\, R'(s^*)$.
2. Penetration correction: $p \leftarrow p + n\,(|d| - d_{\max})$.
3. Normal speed $v_n = v \cdot n$. If $v_n < 0$:
   $$v \leftarrow v - (1 + e_b)\,v_n\,n,\qquad e_b = 0.28$$
4. Tangential scrape friction & yaw kick:
   $$v_t = v - (v\cdot n)n,\qquad v_t \leftarrow v_t \cdot \big(1 - \mu_{\text{rail}}\,\Delta t\big),\qquad \mu_{\text{rail}} = 0.45\;\text{s}^{-1}$$
   Apply scraping yaw torque opposing impact side, spark burst if $|v_n| > 2.0\,\text{m/s}$, barrier damage if $|v_n| > 7.5\,\text{m/s}$:
   $$\text{dmg}_{\text{wall}} = 0.65 \cdot (|v_n| - 7.5)^{1.35}$$

**Off-road drag & grip decay** (for $W/2 < |d| \le d_{\max}$, smoothly ramped over $1.2\,\text{m}$ shoulder apron $\tau = \text{clamp}((|d| - W/2)/1.2, 0, 1)$):

| Surface ID | Grip $\mu_{\text{surf}}$ | Rolling Res $C_{rr}$ | Extra Sand Drag | Dust Mult |
| --- | :-: | :-: | :-: | :-: |
| `asphalt` | `1.00` | `0.018` | `0.00` | `0.25` |
| `concrete` | `0.98` | `0.019` | `0.00` | `0.30` |
| `cracked_asphalt` | `0.94` | `0.024` | `0.00` | `0.60` |
| `steel_grate` | `0.90` | `0.022` | `0.00` | `0.15` |
| `stone_cobble` | `0.86` | `0.028` | `0.00` | `0.50` |
| `salt_flat` | `0.84` | `0.022` | `0.02` | `1.40` |
| `red_dirt` / `gravel` | `0.78` | `0.042` | `0.08` | `2.50` |
| `red_mud` | `0.68` | `0.058` | `0.14` | `1.90` |
| `sand` | `0.64` | `0.072` | `0.18` | `3.00` |
| `oil_slick` | `0.38` | `0.016` | `0.00` | `0.00` |

*(Note: `offroadGripFactor = lerp(1.0, μ_surf, τ)` — `Kala-Bhairav` & Buggy class gain `+12%` off-road grip resilience.)*

---

## 3. 4-Wheel Raycast Suspension, Weight Transfer & Steering

### 3.1 Spring-Damper Force & Bump Stop
Each wheel $i \in \{\text{FL}, \text{FR}, \text{RL}, \text{RR}\}$ casts a ray from chassis hardpoint $H_i$ along chassis down direction $-U_{\text{car}}$ length $L_{\text{rest}} + r_w$ (typical rest travel $L_{\text{rest}} = 0.34\,\text{m}$ cars, $0.44\,\text{m}$ buggies, $0.42\,\text{m}$ trucks).

When ground hit distance is $h_i < L_{\text{rest}} + r_w$:
- Compression: $x_i = \text{clamp}(L_{\text{rest}} + r_w - h_i,\; 0,\; x_{\max})$, $x_{\max} = L_{\text{rest}}$.
- Compression velocity: $v_{\text{rel},i} = (x_i - x_{i,\text{prev}}) / \Delta t$ (filtered $\alpha = 0.6$ to suppress quantization jitter).
- Linear spring-damper force:
  $$F_{\text{susp},i} = k_i\,x_i + c_i\,v_{\text{rel},i}$$
  *(Sign note: here $v_{\text{rel}} > 0$ = compressing = pushes harder UP; written equivalently against extension speed $\dot{x}_{\text{ext}} = -v_{\text{rel}}$ as $F = kx - c\dot{x}_{\text{ext}}$!)*
- Asymmetric bump/rebound damping: `c_bump = 0.85 * c_0`, `c_rebound = 1.15 * c_0` (prevents pogo bounce!).
- Progressive **bump stop** when $x_i > 0.85\,x_{\max}$:
  $$F_{\text{bump},i} = 4.5\,k_i \cdot (x_i - 0.85\,x_{\max}) \cdot \left(\frac{x_i}{x_{\max}}\right)$$
- Force clamp: $F_{\text{susp},i} = \max(0,\; \min(F_{\text{susp},i} + F_{\text{bump},i},\; 4.2\,m_{\text{wheel}}\,g))$ (springs push, never pull down).

**Suspension tuning sanity check** (all 8 rigs sit in the golden sport/rally damping ratio $\zeta = c / (2\sqrt{k m_w}) \in [0.68, 0.74]$, natural frequency $\omega_n = \sqrt{k / m_w} \in [10.3, 11.2]\,\text{rad/s}$, static sag `7.9–9.2 cm`!):

| War Rig | $m$ (kg) | $m_w$ (kg) | $k$ (N/m/wheel) | $c$ (N·s/m/wheel) | $\omega_n$ (rad/s) | $\zeta$ | Static Sag (cm) |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| Interceptor V8 Coupe | 1,420 | 355 | 42,000 | 5,600 | 10.9 | 0.73 | 8.3 |
| Autobahn Interceptor | 1,480 | 370 | 46,000 | 6,000 | 11.2 | 0.73 | 7.9 |
| Dune Ripper Buggy | 980 | 245 | 26,000 | 3,450 | 10.3 | 0.68 | 9.2 |
| Euro Rally Scrapper | 1,120 | 280 | 31,000 | 4,050 | 10.5 | 0.69 | 8.9 |
| Twin-Axle Muscle Rat | 1,680 | 420 | 46,000 | 6,300 | 10.5 | 0.72 | 9.0 |
| Kala-Bhairav Monsoon Beast | 1,740 | 435 | 49,000 | 6,650 | 10.6 | 0.72 | 8.7 |
| War Hauler Armored Truck | 2,650 | 662.5 | 72,000 | 10,200 | 10.4 | 0.74 | 9.0 |
| Wasteland Behemoth Rig | 3,200 | 800 | 86,000 | 12,200 | 10.4 | 0.74 | 9.1 |

### 3.2 Anti-Roll Bar (ARB)
Per axle (front `FL/FR`, rear `RL/RR`), default $k_{\text{arb}} = 0.32\,k$:
$$F_{\text{arb}} = k_{\text{arb}}\,(x_L - x_R)$$
Apply $F_L \leftarrow F_L + F_{\text{arb}}$ and $F_R \leftarrow F_R - F_{\text{arb}}$ when both wheels on the axle are grounded (skip when one wheel is airborne to preserve independent drop articulation!).

### 3.3 Longitudinal & Lateral Weight Transfer
Used directly for visual chassis pitch/roll coupling and normal load $F_{z,i}$ in the tire model:
$$\Delta F_{z,\text{long}} = \frac{m\,a_x\,h_{\text{cg}}}{L_{\text{wb}}},\qquad \Delta F_{z,\text{lat}} = \frac{m\,a_y\,h_{\text{cg}}}{T_w}$$
where $h_{\text{cg}} = 0.52\,\text{m}$ (cars), $0.58\,\text{m}$ (buggy), $0.96\,\text{m}$ (trucks); front/rear roll stiffness bias `0.55 / 0.45`. Per wheel $F_{z,i} = \max(0, F_{\text{susp},i} \pm \Delta F_z)$, clamping minimum active contact load at $0$ when airborne.

### 3.4 Ackermann Steering, Speed Falloff & Counter-Steer Drift Assist
Maximum low-speed road wheel angle $\delta_0 = 33^\circ$ (`0.576 rad`). Speed-sensitive falloff prevents twitchy high-speed flips:
$$\delta_{\max}(v) = \delta_0 \cdot \frac{1}{1 + (v / v_s)^{1.35}},\qquad v_s = 28\,\text{m/s}$$
**Ackermann geometry** for target centerline steer $\delta$ (positive left), wheelbase $L_{\text{wb}}$, track width $T_w$:
$$R_{\text{ack}} = \frac{L_{\text{wb}}}{\tan(\max(|\delta|, 10^{-4}))},\qquad \delta_{\text{inner}} = \text{atan2}\!\left(L_{\text{wb}},\; R_{\text{ack}} - \frac{T_w}{2}\right),\qquad \delta_{\text{outer}} = \text{atan2}\!\left(L_{\text{wb}},\; R_{\text{ack}} + \frac{T_w}{2}\right)$$
**Counter-steer drift assist** (gain $g_{\text{cs}} = 0.0 / 0.35 / 0.65$ for `Off / Low / High` setting):
$$\delta_{\text{final}} = \text{clamp}\!\left(\delta_{\text{cmd}} - g_{\text{cs}}\,\text{clamp}(\beta_{\text{slip}}, -0.55, 0.55),\; -\delta_{\max},\; +\delta_{\max}\right)$$
where chassis slip angle $\beta_{\text{slip}} = \text{atan2}(v_{\text{lat}}, \max(|v_{\text{long}}|, 4.0))$.

---

## 4. Tire Grip, Powertrain, Gears & Aerodynamics

### 4.1 Slip Angle & Slip Ratio
At wheel $i$'s local coordinate frame (rotated by steer angle $\delta_i$ on front wheels):
$$\alpha_i = -\text{atan2}\!\left(v_{y,i},\; \max(|v_{x,i}|, 0.8)\right)\qquad\text{(lateral slip angle, rad)}$$
$$\kappa_i = \frac{\omega_i\,r_w - v_{x,i}}{\max(|\omega_i\,r_w|,\; |v_{x,i}|,\; 1.2)}\qquad\text{(longitudinal slip ratio, clamped }[-1, +1]\text{)}$$
*(Low-speed denominator floor `0.8 / 1.2 m/s` prevents sign oscillation & NaN blow-up at standstill!)*

### 4.2 Simplified Pacejka Magic Formula + Combined Slip Circle
Normalized friction factor:
$$\mu(\xi) = D \sin\!\Big(C \arctan\!\big(B\xi - E(B\xi - \arctan(B\xi))\big)\Big)$$
Default asphalt tire parameters (lateral): `B = 8.5, C = 1.65, D = μ_peak, E = 0.65`; longitudinal: `B = 10.0, C = 1.90, D = μ_peak, E = 0.70`.

**Worked Sanity-Check Table** (`Interceptor V8`: `B=8.5, C=1.65, D=1.22, E=0.65`, static wheel load $F_z = 3{,}482\,\text{N}$):

| Slip Angle $\alpha$ | rad | $\mu_y(\alpha)$ | Lateral Force $F_y$ (N) |
| :-: | :-: | :-: | :-: |
| `0°` | `0.000` | `0.000` | `0` |
| `2°` | `0.035` | `0.550` | `1,916` |
| `4°` | `0.070` | `0.906` | `3,155` |
| `6°` | `0.105` | `1.086` | `3,781` |
| `8°` | `0.140` | `1.169` | `4,071` |
| `10°` | `0.175` | `1.205` | `4,197` |
| `12°` | `0.209` | `1.218` *(peak)* | `4,243` |
| `16°` | `0.279` | `1.214` | `4,229` |
| `20°` | `0.349` | `1.195` | `4,162` |

**Combined Slip Circle Clamp** (prevents simultaneous 100% braking + 100% cornering):
$$F_{\max,i} = \mu_{\text{eff},i}\,F_{z,i},\qquad F_{\text{raw}} = \sqrt{F_{x,i}^2 + F_{y,i}^2}$$
$$\text{if } F_{\text{raw}} > F_{\max,i}:\quad (F_{x,i}, F_{y,i}) \leftarrow (F_{x,i}, F_{y,i}) \cdot \frac{F_{\max,i}}{F_{\text{raw}}}$$

**Handbrake Drift Curve** (`Space` held): on rear wheels (`RL/RR`), multiply lateral `D` by `0.48` and apply brake torque `T_hb = 2,600 N·m`, snapping the tail out cleanly while front wheels maintain `1.00×` bite for crisp steering control!

### 4.3 Engine Torque Curve, Gears, Differential & Supercharger
Normalized RPM $u = \text{clamp}((\text{RPM} - \text{RPM}_{\text{idle}}) / (\text{RPM}_{\text{red}} - \text{RPM}_{\text{idle}}), 0, 1)$ ($\text{RPM}_{\text{idle}} = 900$, $\text{RPM}_{\text{red}} = 7{,}200$ cars / `6,200` trucks):
$$\tau_{\text{curve}}(u) = 0.62 + 0.58\,u - 0.34\,u^2 - 0.08\,u^3\quad(\text{clamped }[0.45, 1.00])$$
Peaks strongly across mid-range (`u ≈ 0.55–0.70`, classic supercharged V8 grunt!).
- Peak torque: $T_{\text{peak}} = \frac{P_{\text{eng}} \cdot 60}{2\pi \cdot \text{RPM}_{\text{peak\_pwr}}}$ (scaled by `turbo` & `engine` upgrades).
- **Turbo / Supercharger Spool** $s_b \in [0, 1]$:
  $$\frac{ds_b}{dt} = \begin{cases} 2.8\cdot\text{throttle} - 0.4\,s_b & \text{throttle} > 0.25 \\ -3.6\,s_b & \text{otherwise (blow-off hiss!)} \end{cases}$$
  Effective torque: $T_{\text{eng}} = T_{\text{peak}} \cdot \tau_{\text{curve}}(u) \cdot (1 + 0.28\,s_b) \cdot \text{throttle}$.
- **Gear Ratios** (`Interceptor V8`, final drive `3.42`, $r_w = 0.36\,\text{m}$, redline `7,200 RPM`):

| Gear | Ratio | Top Speed @ Redline |
| :-: | :-: | :-: |
| `R` | `-3.40` | `84 km/h` (soft-capped `45 km/h`) |
| `G1` | `3.10` | `25.60 m/s (92.2 km/h)` |
| `G2` | `2.05` | `38.72 m/s (139.4 km/h)` |
| `G3` | `1.48` | `53.63 m/s (193.1 km/h)` |
| `G4` | `1.14` | `69.62 m/s (250.6 km/h)` |
| `G5` | `0.92` | `86.27 m/s (310.6 km/h)` |
| `G6` | `0.76` | `104.43 m/s (375.9 km/h)` |

Auto-shift thresholds: upshift at `0.92 × RPM_red`, downshift at `0.56 × RPM_red`, `0.11 s` clutch cut torque dip + exhaust pop SFX!
- **Wheel Drive Force & Engine Braking**:
  $$F_{\text{drive}} = \frac{T_{\text{eng}} \cdot g_{\text{gear}} \cdot g_{\text{final}} \cdot \eta_{\text{dt}}}{r_w},\qquad \eta_{\text{dt}} = 0.85$$
  Engine brake (when `throttle == 0`): $F_{\text{eb}} = -0.18\,T_{\text{peak}}\,g_{\text{gear}} / r_w$.
- **Differential Torque Split** (`front / rear`):
  - **RWD** (`interceptor_v8`, `twin_axle_muscle`): `0% / 100%`
  - **AWD** (remaining 6 rigs): `40% / 60%` (rally/muscle bias keeps playful controllable power slides!)
  - Optional FWD fallback supported by parameterized `frontTorqueSplit ∈ [0, 1]`.

### 4.4 Aerodynamic Drag, Downforce & Drag Equilibrium
$$\vec{F}_{\text{drag}} = -\frac{1}{2}\rho\,C_d\,A\,\|\vec{v}\|\,\vec{v},\qquad F_{\text{down}} = \frac{1}{2}\rho\,C_l\,A\,v_{\text{long}}^2,\qquad \rho = 1.225\,\text{kg/m}^3$$
Apply $F_{\text{down}}$ split `42%` front / `58%` rear directly into wheel normal loads $F_{z,i}$.

**Worked Sanity Check** (`Interceptor V8`: $C_d=0.36, A=2.08\,\text{m}^2, C_l=0.45$):

| Speed | `km/h` | $F_{\text{drag}}$ (N) | $P_{\text{drag}}$ (kW) | $F_{\text{down}}$ (N) |
| :-: | :-: | :-: | :-: | :-: |
| `20 m/s` | `72.0` | `183` | `3.7` | `229` |
| `40 m/s` | `144.0` | `734` | `29.4` | `917` |
| `60 m/s` | `216.0` | `1,651` | `99.1` | `2,064` |
| `78 m/s` | `280.8` | `2,790` | `217.6` | `3,488` |
| `93 m/s` | `334.8` *(Nitro)* | `3,967` | `368.9` | `4,958` |

*(At `78 m/s`, `P_drag (217.6 kW) + P_roll (19.6 kW) = 237.2 kW` vs wheel power `267.8 kW` — clean climbing reserve!)*

**Full 8-Rig Stock Performance Check** (verified numerically via `dt=0.005` integration):

| War Rig | Mass | P/W (kW/t) | $C_d$ | $A$ ($\text{m}^2$) | $\mu$ | Top Speed (Gov / Drag) | Nitro Est. | 0–100 km/h |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| Interceptor V8 Coupe | 1,420 | 221.8 | 0.36 | 2.08 | 1.22 | 280.8 / 293.0 | 333.6 | 3.23 s |
| Autobahn Interceptor | 1,480 | 253.4 | 0.32 | 2.04 | 1.27 | 302.4 / 325.3 | 370.3 | 2.67 s |
| Dune Ripper Buggy | 980 | 219.4 | 0.48 | 1.98 | 1.18 | 239.4 / 239.4 | 272.3 | 2.94 s |
| Euro Rally Scrapper | 1,120 | 227.7 | 0.40 | 2.05 | 1.29 | 262.8 / 265.8 | 302.4 | 2.82 s |
| Twin-Axle Muscle Rat | 1,680 | 220.2 | 0.42 | 2.28 | 1.16 | 273.6 / 285.0 | 324.4 | 3.36 s |
| Kala-Bhairav Monsoon Beast | 1,740 | 238.5 | 0.40 | 2.32 | 1.21 | 288.0 / 299.5 | 340.8 | 2.76 s |
| War Hauler Armored Truck | 2,650 | 166.0 | 0.62 | 3.90 | 1.07 | 221.6 / 221.6 | 252.3 | 3.62 s |
| Wasteland Behemoth Rig | 3,200 | 162.5 | 0.68 | 4.30 | 1.05 | 219.8 / 219.8 | 250.3 | 3.69 s |

---

## 5. Nitro / Boost & Heat-Cooling System

- Tank capacity: $N_{\max} = 100$ base (up to `140` at Nitro L5).
- **Charge Rates**:
  - Drift (`|α_chassis| >= 12°`, `v >= 16 m/s`): `+14.0 / s`
  - Slipstream / Draft: `+10.0 / s`
  - Airborne Jump: `+8.0 / s`
  - Near-Miss (`dist < 3.4 m`, `v_rel > 8 m/s`): `+10` instant (`2.0 s` per-rival cooldown)
  - Heavy Ram Hit: `+8` instant
  - Scrap Pickup: `+22` instant · Nitro Pad: `+30` instant + `0.9 s` free surge
  - Takedown: `+35` instant
- **Discharge** (active when `nitroPressed && fuel >= 10 && !overheated` or continuing down to `0`):
  - Drain rate: `28.0 / s` (full tank ≈ `3.57 s` burn)
  - Extra forward thrust: $F_{\text{nitro}} = 0.45 \cdot m \cdot g \cdot \text{nitroThrustMult}$ (applied along chassis forward `-Z`, plus temporarily scales effective top-speed governor by `1.18–1.22×`).
- **Thermal / Heat Curve** (`heat ∈ [0, 1]`):
  $$\frac{d(\text{heat})}{dt} = \begin{cases} +0.3125 & \text{while burning (hits 1.0 at 3.2 s continuous!)} \\ -0.45 & \text{when idle} \\ -0.55 & \text{during overheat lockout until } \text{heat} \le 0.25 \end{cases}$$

---

## 6. Combat & Ramming Impulse Physics

### 6.1 Rigid-Body Impulse With Rotation
On OBB/capsule overlap between Rig 1 and Rig 2 with contact normal $\hat{n}$ pointing **1 → 2** and contact levers $\vec{r}_1, \vec{r}_2$ from each center of mass:
$$\vec{v}_{c1} = \vec{v}_1 + \vec{\omega}_1 \times \vec{r}_1,\qquad \vec{v}_{c2} = \vec{v}_2 + \vec{\omega}_2 \times \vec{r}_2,\qquad v_{\text{rel},n} = (\vec{v}_{c2} - \vec{v}_{c1}) \cdot \hat{n}$$
Only resolve if closing ($v_{\text{rel},n} < 0$). With restitution $e = 0.25$ and yaw moment of inertia $I_y = \frac{1}{12}m(L^2 + W^2)$:
$$J = \frac{-(1 + e)\,v_{\text{rel},n}}{\frac{1}{m_1} + \frac{1}{m_2} + \frac{(\vec{r}_1 \times \hat{n})_y^2}{I_{y1}} + \frac{(\vec{r}_2 \times \hat{n})_y^2}{I_{y2}}}$$
$$\vec{v}_1 \leftarrow \vec{v}_1 - \frac{J}{m_1}\hat{n},\quad \vec{v}_2 \leftarrow \vec{v}_2 + \frac{J}{m_2}\hat{n},\quad \omega_{y1} \leftarrow \omega_{y1} - \frac{J(\vec{r}_1 \times \hat{n})_y}{I_{y1}},\quad \omega_{y2} \leftarrow \omega_{y2} + \frac{J(\vec{r}_2 \times \hat{n})_y}{I_{y2}}$$
Clamp $\omega_y \in [-3.2, +3.2]\,\text{rad/s}$ and add positional Baumgarte separation (`0.8 * penetration`) so cars never tunnel or stick.

**Worked Center-Line Examples** (`e = 0.25`, `r × n = 0`):

| Collision Pair | $m_1 / m_2$ | Closure Speed | $J$ (N·s) | $\Delta v_1$ (m/s) | $\Delta v_2$ (m/s) |
| --- | :-: | :-: | :-: | :-: | :-: |
| Muscle → Interceptor | `1680 / 1420` | `18 m/s` | `17,315` | `-10.31` | `+12.19` |
| Behemoth → Buggy | `3200 / 980` | `22 m/s` | `20,632` | `-6.45` | `+21.05` |
| Interceptor → Interceptor | `1420 / 1420` | `12 m/s` | `10,650` | `-7.50` | `+7.50` |

### 6.2 Directional Armor, Spike Bonus, Side-Shunt & Damage
Let $\theta_{\text{hit},k} = \arccos(\text{clamp}(\text{fwd}_k \cdot (-\hat{n}_k), -1, 1))$ be where Rig $k$ got hit:
- **Front armor** (`< 45°`): damage received mult `0.72` (toughest zone!)
- **Side armor** (`45°–135°`): damage received mult `1.15` (T-bone sweet spot!)
- **Rear armor** (`> 135°`): damage received mult `1.00`
- **Attacker spike bonus** (when Rig $k$ strikes with its front `< 35°` or shunts sideways): multiplier `spikeMult` (`1.10×–1.58×`, upgraded up to `+28%` via `Ram & Weapons`).
- **Nitro attacker bonus**: `1.30×` if attacker is burning Nitro.
- **Side-Shunt impulse**: lateral impulse `m * 5.2 m/s` (`3.8 m/s` if Nitro < 6), cooldown `1.4 s`, lasts `0.18 s` damped pulse.
- **Damage formula** (when $|v_{\text{rel},n}| \ge 4.0\,\text{m/s}$):
  $$\text{dmg}_{\text{to }2} = 0.0021 \cdot J \cdot \text{zoneMult}_2 \cdot \text{spikeMult}_1 \cdot \text{nitroMult}_1 \cdot \text{armorResist}_2$$
  *(Example: Muscle `1.32×` rams Interceptor side `1.15×` at `18 m/s` → `0.0021 * 17315 * 1.15 * 1.32 = 55.2 HP` = ~44% of Interceptor's 125 HP — brutal, readable 2–3-ram takedowns!)*
- **Health / Wreck / Respawn**: `HP <= 0` → `WRECKED` state for `1.6 s` → respawn on last spline checkpoint with `HP = 0.65 * maxHP`, `v = 12 m/s`, **invulnerability timer `2.5 s`**.

---

## 7. Jump Ramp Kinematics & Airborne Damping

- **Ramp Launch**: driving over a ramp volume tilted at pitch $\theta_{\text{ramp}} \in [15^\circ, 22^\circ]$ aligns upward velocity cleanly along the ramp plane once exiting the lip: $v_y = \max(v_y, v_{\text{long}} \tan\theta_{\text{ramp}} \cdot 0.92)$.
- **Ideal ballistic flight check** (e.g., `v = 55 m/s`, $\theta = 16^\circ$):
  $$v_y = 14.5\,\text{m/s},\quad t_{\text{air}} = \frac{2v_y}{g} \approx 2.96\,\text{s},\quad R_{\text{jump}} \approx v_x\,t_{\text{air}} \approx 156\,\text{m}\text{ (capped with aero drag } \sim 110\text{–}135\,\text{m)}$$
- **Airborne Pitch / Roll Damping**: when all 4 wheels lose contact, gently stabilize chassis orientation toward velocity vector (prevents random barrel-roll flips while preserving dramatic nose-down arc!):
  $$\vec{\tau}_{\text{air}} = -k_{\text{att}}\,(\theta - \theta_{\text{vel}}, 0, \phi) - c_{\text{att}}\,\vec{\omega}_{\text{air}},\quad k_{\text{att}} = 3.2,\quad c_{\text{att}} = 4.6$$
- **Landing Impact**: when vertical impact speed $|v_{y,\text{hit}}| > 5.0\,\text{m/s}$:
  - Clamp suspension penetration strictly (`x <= x_max`) to stop floor clipping.
  - Spawn dust ring + sparks (`|v_y| > 9.5 m/s`) + camera micro-shake `trauma += clamp((|v_y| - 5)/14, 0, 0.7)`.
  - Landing damage only above extreme crash drops (`|v_y| > 16 m/s`): `dmg = 1.4 * (|v_y| - 16)`.

---

## 8. AI Racing Controller & Bounded Rubber-Banding

### 8.1 Pure Pursuit & Curvature Speed Look-Ahead
- Look-ahead distance: $L_a = \text{clamp}(12 + 0.45\,v,\; 12,\; 42)\,\text{m}$.
- Target point: $C(s + L_a) + d_{\text{target}}\,R'(s + L_a)$.
- Steering command from heading error $\eta = \text{atan2}(e_x, -e_z)$ in AI local space:
  $$\delta_{\text{ai}} = \text{clamp}\!\left(\text{atan2}(2 L_{\text{wb}} \sin\eta,\; L_a),\; -\delta_{\max},\; +\delta_{\max}\right)$$
- **Curvature braking target speed** scanned across `[s+10m .. s+140m]` (factoring road banking angle $\phi$!):
  $$v_{\max}(s) = \sqrt{\frac{g\,R_{\text{turn}}(s)\,\big(\sin\phi_{\text{eff}} + \mu_{\text{ai}}\cos\phi_{\text{eff}}\big)}{\max(\cos\phi_{\text{eff}} - \mu_{\text{ai}}\sin\phi_{\text{eff}}, 0.2)}}$$

**Worked Cornering Speed Table** (`μ = 1.22`, flat vs `12°` banking — matches real `ROUTE_ATLAS.md` corner radii!):

| Route Corner $R$ | Flat $v_{\max}$ | `12°` Banked $v_{\max}$ |
| :-: | :-: | :-: |
| `44 m` (Hoover Dam Hairpin) | `22.95 m/s (82.6 km/h)` | `28.89 m/s (104.0 km/h)` |
| `66 m` (Route 66 Chicane) | `28.11 m/s (101.2 km/h)` | `35.39 m/s (127.4 km/h)` |
| `73 m` (Mojave Switchback) | `29.56 m/s (106.4 km/h)` | `37.22 m/s (134.0 km/h)` |
| `100 m` (Red Mesa / Detroit) | `34.60 m/s (124.5 km/h)` | `43.56 m/s (156.8 km/h)` |
| `115 m` (Alpine Pass) | `37.10 m/s (133.6 km/h)` | `46.71 m/s (168.2 km/h)` |
| `164 m` (Thar / Ruhrbahn) | `44.30 m/s (159.5 km/h)` | `55.78 m/s (200.8 km/h)` |

### 8.2 Overtaking, Avoidance & Utility Combat
- Desired lane $d_{\text{target}}$ minimizes total potential cost across 5 lateral candidate lanes inside `[-0.36W, +0.36W]`:
  $$U(d) = 0.25\,|d - d_{\text{pref}}| + \sum_{\text{obs}} \frac{w_{\text{obs}}}{(s_{\text{obs}}-s)^2 + 3(d-d_{\text{obs}})^2 + 4}$$
  (Hazards like mines/oil/wrecks carry high repulsive $w_{\text{obs}}$; scrap caches carry mild attractive $-w_{\text{scrap}}$!)
- **Combat Utility** (ticked at `10 Hz`): if rival/player is within `6.5 m` laterally & `±5 m` longitudinally:
  - `shuntScore = aggression * (myWeight / targetWeight) * (targetHp < 0.6 ? 1.5 : 1.0) - wallProximityPenalty`
  - Fire side-shunt if `shuntScore > 0.72` (respects identical `1.4 s` cooldown as player!).
- **Nitro Decision**: trigger when straight curvature $R > 140\,\text{m}$ for next `90 m`, `fuel >= 35`, and either attacking a gap (`gap > 25 m`) or final-lap sprint.

### 8.3 Bounded Fair Rubber-Banding Curve
Let $\Delta s = s_{\text{ai}} - s_{\text{player}}$ (positive = AI ahead). Rubber-band power multiplier is **strictly clamped** so great driving always pulls away and bad driving is never impossibly punished:
$$m_{\text{rb}}(\Delta s) = \text{clamp}\!\left(1.0 - k_{\text{rb}}\,\tanh\!\left(\frac{\Delta s}{140}\right),\; m_{\min},\; m_{\max}\right)$$

| Difficulty | Base AI Pace | $k_{\text{rb}}$ | $[m_{\min}, m_{\max}]$ | AI Aggression |
| --- | :-: | :-: | :-: | :-: |
| **Easy** | `0.84` | `0.10` | `[0.76, 0.96]` | `0.35` |
| **Medium** | `0.93` | `0.10` | `[0.84, 1.03]` | `0.58` |
| **Hard** | `1.00` | `0.08` | `[0.92, 1.08]` | `0.78` |
| **Fury** | `1.06` | `0.05` | `[0.98, 1.12]` | `0.95` |

*(No teleporting! No invisible +50% cheat speed!)*

---

## 9. Scoring, Combo & Medal Thresholds

- **Drift Score**: `round(65 * driftDurationSec * (avgSpeed / 30) * tierMult)` (`tierMult = 1.0 / 1.5 / 2.2` for Amber/Orange/White-Gold).
- **Airtime**: `round(90 * airSec * (airSec > 1.2 ? 1.5 : 1.0))` on clean landing.
- **Near Miss**: `120` base (`×1.5` during Nitro).
- **Draft Chain**: `40 / s` continuous while `draft >= 0.5`.
- **Ram Hit / Takedown**: `60` (heavy ram `> 12 dmg`) · **`250` per Takedown**.
- **Clean Sector**: `150` per 1/3-lap sector with zero wall damage `> 4 HP`.
- **Combo Multiplier**: `combo = min(5.0, 1.0 + 0.25 * eventsInWindow)`, resets if `4.5 s` elapses without an event or on hard wreck.
- **Position Finish Bonus**: `1st: 1200, 2nd: 900, 3rd: 680, 4th: 480, 5th: 340, 6th: 240, 7th: 160, 8th: 100`.
- **Medals / Stars per Route**: Time Trial / Circuit 3-lap time ratios relative to `targetLapTime` from `ROUTE_ATLAS.md`:
  - **Gold (3★)**: `<= 3 * targetLapTime * 0.96` (plus finishing `1st` in Campaign Circuit)
  - **Silver (2★)**: `<= 3 * targetLapTime * 1.08` (or `2nd–3rd` finish)
  - **Bronze (1★)**: `<= 3 * targetLapTime * 1.24` (or completing race)

---

## 10. Fixed Timestep Accumulator & Deterministic PRNG

### 10.1 Fixed Timestep (`FIXED_DT = 1 / 120 s`)
```ts
export const FIXED_DT = 1 / 120;
export const MAX_FRAME_DT = 0.05;
export const MAX_SUBSTEPS = 8;

let accumulator = 0;
function tick(rawDtSec: number) {
  const dt = Math.min(Math.max(rawDtSec, 0), MAX_FRAME_DT);
  accumulator += dt * timeScale; // timeScale=0.40 during takedown slow-mo
  let steps = 0;
  while (accumulator >= FIXED_DT && steps < MAX_SUBSTEPS) {
    physicsWorld.step(FIXED_DT, inputSnapshot);
    accumulator -= FIXED_DT;
    steps++;
  }
  const alpha = Math.min(accumulator / FIXED_DT, 1);
  renderWorld.syncInterpolated(alpha);
}
```
Stores `prevPos/prevQuat` and `currPos/currQuat` per rigid body, rendering `lerp(prevPos, currPos, alpha)` and `slerp(prevQuat, currQuat, alpha)` — silk-smooth on 60 Hz, 120 Hz, 144 Hz, and 240 Hz monitors with identical physics outcomes!

### 10.2 Deterministic PRNG (`Mulberry32`)
Used for all procedural prop scattering, rock jitter, surface cracks, dust variance, and AI lane seeds so tracks reproduce identically every run:
```ts
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
```
Seed formula per route: `fnv1a32(routeId) ^ (variantIndex * 0x9e3779b9)`.
