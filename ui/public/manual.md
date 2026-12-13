# TH-132M Induction Motor: Service and Troubleshooting Manual

Demo reference motor for Third Hand. These values are typical for an IEC 132M, 7.5 kW, 4-pole TEFC motor and follow the cited standards. On a real machine, always confirm against its nameplate and the manufacturer's manual.

## 1. Nameplate

| Item | Value |
|---|---|
| Type | 3-phase squirrel-cage induction motor, TEFC (IC411), IP55 |
| Frame | IEC 132M, foot mounted (IM B3) |
| Rated output | 7.5 kW (10 hp), duty S1 (continuous) |
| Voltage / connection | 400 V delta / 690 V star, 50 Hz |
| Rated current | 14.5 A at 400 V |
| Rated speed | 1460 rpm (4-pole, synchronous 1500 rpm, slip about 2.7%) |
| Efficiency / power factor | IE3, 90.4% / 0.83 |
| Starting current | about 7 x rated current (DOL) |
| Rated torque | 49 Nm |
| Insulation | Class F (155 C), temperature rise class B (80 K) |
| Ambient / altitude | -20 to +40 C, up to 1000 m |
| Mass | about 60 kg |
| DE bearing (front_bearing) | 6308-2Z-C3, sealed, greased for life |
| NDE bearing (rear_bearing) | 6208-2Z-C3, sealed, greased for life |

## 2. Dimensions (CAD data, mm)

| Code | Meaning | Value |
|---|---|---|
| H | Shaft centre height | 132 |
| A | Distance between foot holes, across | 216 |
| B | Distance between foot holes, along | 178 |
| C | Shaft shoulder to nearest foot holes | 89 |
| K | Foot hole diameter | 12 (use M10 bolts) |
| D | Shaft diameter, DE | 38 k6 |
| E | Shaft extension length | 80 |
| F x GD | Key width x height | 10 x 8 |
| G | Shaft to bottom of keyway | 33 |
| Shaft centre hole | Tapped | M12 (DR) |
| Overall length (approx.) | | 495 |

## 3. Parts

| Part id | Description | Wear / failure notes |
|---|---|---|
| housing | Cast iron finned frame | Clogged fins cause overheating. Cracks around feet come from soft foot or over-torqued bolts. |
| stator | Laminated core, 3-phase copper windings, class F | Insulation breakdown, moisture, single-phasing burn (two phases scorched). |
| rotor | Squirrel cage, die-cast aluminium bars and end rings | Broken bars: speed hunting, 2 x slip frequency sidebands, current pulsing. |
| shaft | Steel, D = 38 k6 | Bent shaft, worn keyway, fretting at the bearing seats. |
| front_bearing | DE ball bearing 6308-2Z-C3 | Most common failure. Causes: misalignment, belt overload, contamination, shaft currents (VFD). |
| rear_bearing | NDE ball bearing 6208-2Z-C3 | Usually lasts longer than DE. Check it whenever the DE bearing fails. |
| front_end_shield | DE end shield, holds the 6308 bearing | Worn bearing housing, so the bearing outer ring spins (polished bore). |
| rear_end_shield | NDE end shield, holds the 6208 bearing and the wave spring | Missing wave spring gives axial float and noise. |
| cooling_fan | Polypropylene fan on the NDE shaft end | Broken blades cause unbalance and overheating. A loose fan rattles. |
| fan_cover | Steel guard with air inlet grill | Blocked grill leads to overheating. A dented cover can rub the fan. |
| terminal_box | 6 terminals (U1 V1 W1 / W2 U2 V2), earth stud | Loose or overheated lugs, a wrong star/delta link, water ingress. |
| mounting_feet | Cast feet, 4 x 12 mm holes | Soft foot, loose bolts, cracked feet. |

## 4. Torque values (8.8 bolts, lightly oiled)

| Joint | Size | Torque |
|---|---|---|
| Foot mounting bolts | M10 | 49 Nm |
| End shield bolts | M8 | 25 Nm |
| Fan cover screws | M5 | 4 Nm |
| Terminal box lid screws | M5 | 3 Nm |
| Terminal studs (brass) | M6 | 3 Nm |
| Earth stud | M6 | 5 Nm |
| Eyebolt (lifting) | M12 | Fully seated, by hand |

## 5. Acceptance limits and test values

| Check | Limit | Standard / note |
|---|---|---|
| Insulation resistance, winding to earth | Minimum 5 MOhm at 500 V DC, 1 min, corrected to 40 C. New or rewound motor: above 100 MOhm. | IEEE 43 |
| Polarization index (10 min / 1 min) | 2.0 or more | IEEE 43 |
| Phase-to-phase winding resistance imbalance | 2% or less (about 1.1 Ohm per phase at 20 C) | Compare all 3 phases |
| Supply voltage | Within plus or minus 5% of 400 V (frequency within plus or minus 2%) | IEC 60034-1 zone A |
| Voltage imbalance | 1% or less. Above 1%, derate. Never run above 5%. | NEMA MG1 |
| Current imbalance (loaded) | 10% or less | Investigate above this |
| No-load current | About 35 to 45% of rated, so 5 to 6.5 A | |
| Vibration, rigid mount | Below 1.4 mm/s rms good. 1.4 to 2.8 acceptable. 2.8 to 4.5 limited operation. Above 4.5 damage likely. | ISO 20816-3, group 2 |
| Bearing housing temperature | Normal up to 80 C. Alarm 90 C. Stop 100 C. | |
| Frame surface temperature | Up to about 80 C at full load is normal (hot to touch) | |
| Shaft runout at the shaft end | 0.04 mm or less | IEC 60072-1, normal class |
| Axial float | 0.1 to 0.3 mm, held by the wave spring | |
| Coupling alignment at 1500 rpm | Offset 0.05 mm or less. Angularity 0.05 mm per 100 mm or less. | |
| Soft foot | 0.05 mm or less at any foot | Use shims, no more than 3 per foot |
| Bearing fit on the shaft | k5 interference. Heat the bearing to 110 C, never above 120 C. | Induction heater |

## 6. Safety rules (always)

1. Lock out and tag out the supply before opening the terminal box or touching the shaft. Test for zero voltage on all 3 phases and earth with a proven tester.
2. Wait until the shaft has stopped. A coasting load can drive the motor as a generator.
3. VFD-fed motors: wait at least 5 minutes after isolation for the DC bus to discharge, and verify it.
4. Disconnect the VFD or soft starter before an insulation (megger) test. Discharge the winding to earth after testing.
5. Never run the motor with the fan cover removed.
6. Lift only by the eyebolt, and only the motor (never with the driven machine attached). Lift vertically.
7. Never hammer on a bearing, the shaft end or the fan. Use pullers and a heater.
8. Hot surfaces: the frame can reach 80 C or more. Let it cool or wear gloves.
9. Use PPE: safety glasses, gloves, and safety shoes when lifting.
10. Reconnect the earth before anything else, and check rotation direction with the load uncoupled.

## 7. Troubleshooting

For each symptom, check the causes in order: most likely first.

### 7.1 Motor will not start, hums
- Lost phase (blown fuse, tripped breaker, broken cable): measure all 3 line voltages at the terminal_box.
- Wrong star/delta link for the supply: 400 V supply needs a delta connection (links U1-W2, V1-U2, W1-V2).
- Load jammed, or a bearing seized: uncouple and turn the shaft by hand. If it is stiff, check front_bearing and rear_bearing.
- Open stator winding: measure phase resistances. One phase reads open, or they differ by more than 2%.
- Low supply voltage during start (more than 10% dip): measure at the terminals while starting.

### 7.2 Motor starts but trips on overload
- Mechanical overload: measure the current. Above 14.5 A means the load is too heavy or the driven machine is binding.
- Voltage imbalance or low voltage: check against section 5.
- Overload relay set wrong: set it to the rated current, 14.5 A.
- Starting time too long (heavy inertia): consider a soft starter.
- Winding fault (turn-to-turn short): unequal currents, smell. Run a surge test.

### 7.3 Overheating
- Blocked air flow: clean the fan_cover grill and the housing fins.
- Broken or loose cooling_fan.
- Overload: compare the current with 14.5 A.
- Voltage imbalance: 1% imbalance can cause about 6 to 10% extra winding heating.
- Ambient above 40 C, or altitude above 1000 m: derate.
- Too many starts per hour: about 6 per hour maximum for this size, spaced out.
- Single-phasing while running: two phases draw high current.

### 7.4 Excessive vibration
- Misalignment (high axial reading, 2 x running speed): realign to section 5.
- Unbalance (1 x running speed, mostly radial): check the coupling, the cooling_fan and dirt build-up.
- Soft foot or loose mounting_feet: loosen one bolt at a time while measuring vibration. Shim to 0.05 mm or less.
- Bearing defect (high-frequency noise, rising temperature): front_bearing or rear_bearing.
- Bent shaft: runout above 0.04 mm at the shaft end.
- Broken rotor bars (slip-frequency beating, current fluctuating at 2 x slip frequency): rotor.
- Electrical (100 Hz vibration that disappears the instant power is cut): uneven air gap or a winding fault.

### 7.5 Bearing noise or bearing hot
- Grinding: contamination or a damaged race. Replace the bearing.
- Squeal: lack of lubrication (on sealed bearings this means end of life), or the bearing is preloaded.
- Rumble or growl that rises with speed: raceway spalling. Replace it.
- Hot bearing (above 90 C): misalignment, belt tension too high, wrong fit, or a missing wave spring in the rear_end_shield.
- VFD motor with frosted or fluted races: shaft currents. Fit an insulated NDE bearing or a shaft grounding ring.
- Always replace both bearings together, and check the bearing seats on the shaft and in the end shields.

### 7.6 Low insulation resistance
- Moisture, from storage or condensation: dry out with low-voltage heating or an oven at 80 to 90 C, then retest.
- Contamination by oil or conductive dust: clean the stator and retest.
- Damaged leads in the terminal_box: disconnect the leads and test the winding alone.
- Still below 5 MOhm after drying: send for rewind.

### 7.7 Wrong rotation direction
- Swap any two supply phases at the terminal_box (with the supply isolated).

### 7.8 Burning smell or smoke
- Stop immediately and isolate. Check the winding (megger and phase resistance) and the terminal lugs. Look for scorching on one or two phases of the stator (single-phasing).

## 8. Maintenance schedule

| Interval | Task |
|---|---|
| Weekly | Listen for noise, feel for heat and vibration, check the air inlet is clear |
| 3 months | Clean the fins and grill. Check the foot bolts are at 49 Nm. Record vibration. |
| 6 months | Check the terminal box for tightness (3 Nm) and moisture. Check the cable glands. |
| Yearly | Megger test. Measure phase resistances. Check alignment. Check bearing condition. |
| About 20,000 to 40,000 h, or on symptoms | Replace both bearings (6308-2Z-C3 DE, 6208-2Z-C3 NDE) |

## 9. Procedure: replace the drive-end bearing

1. Isolate power (LOTO), open the terminal_box, and disconnect and label the cables.
2. Remove the fan_cover (M5 screws).
3. Remove the cooling_fan clip, then pull the fan off.
4. Mark the end shields against the frame. Remove the rear_end_shield (M8 bolts) and keep the wave spring.
5. Remove the front_end_shield (M8 bolts). Support the shaft.
6. Withdraw the rotor with the shaft from the DE, keeping it centred so it does not touch the stator.
7. Pull off the old 6308-2Z-C3. Check the shaft seat (38 k5 bearing seat, no fretting). Heat the new bearing to 110 C (maximum 120 C) and push it onto the shoulder. Replace the NDE 6208-2Z-C3 as well.
8. Reassemble in reverse, aligning your marks. End shield bolts 25 Nm, crosswise. Fit the wave spring at the NDE. Fan cover 4 Nm. Turn the shaft by hand: it must turn freely. Megger test (5 MOhm or more). Check rotation uncoupled, then realign the coupling to section 5.
