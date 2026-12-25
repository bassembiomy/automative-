# AutoScan OBD2

A React + TypeScript web app that reads, explains and clears car trouble codes (DTCs) through a **USB or Bluetooth ELM327 adapter**, straight from the browser on a computer or an Android phone. Built for **2002+ Korean, German, Japanese, Chinese (including MG), American, European and other cars**, covering all code sections (**P** powertrain, **C** chassis, **B** body, **U** network). A built-in **Simulator** lets you try everything without a car or an adapter.

## Features

- **Automatic protocol detection** - ISO 9141-2, ISO 14230-4 KWP2000 (5-baud and fast init), SAE J1850 PWM/VPW and ISO 15765-4 CAN (11/29 bit, 250/500 kbaud). If the adapter's automatic search fails, every protocol is tried in turn; a protocol can also be chosen by hand.
- **Read codes** - stored (Mode 03), pending (Mode 07) and permanent (Mode 0A) codes, MIL status and DTC count (Mode 01 PID 01), and **freeze frame** data (Mode 02).
- **Plain-language explanations** - title, system, severity (always shown with icon and text), symptoms, likely causes, suggested fixes and a "can I drive?" answer.
- **Clear codes** (Mode 04) behind a confirmation dialog with preconditions and a mandatory checkbox.
- **Module scan on CAN cars** (11 and 29 bit) - queries the known module addresses of the brand with UDS `19 02`, or KWP2000 `18` on older modules (engine, transmission, ABS, airbag, body, gateway...) and can clear a module with UDS `14 FF FF FF`.
- **Repair assistant** - groups the stored codes into probable root causes with the order to repair them, checklists, and a check after clearing that also looks at the self-tests (readiness monitors).
- **Tuning studio** - open a calibration file, load a TunerPro XDF definition, edit maps, or calculate a tune within the limits of the engine (2 to 16 cylinders). See [below](#tuning-studio).
- **Mileage check** - compares the dashboard with the mileage in the control units and with service records. See [below](#mileage-check).
- **Installable and offline** - can be added to the home screen and opens without a connection.
- **Sound & vibration analysis** - record or upload the car; its amplitude spectrum is compared with crank, firing, wheel and propshaft speeds to suggest where a fault comes from. See [below](#sound--vibration-analysis).
- **Live data** - gauges and sparklines for the PIDs your car supports (rpm, speed, coolant, load, fuel trims, MAF, throttle, voltage, temperatures...). Metric or imperial units.
- **VIN read and offline VIN decode** to make and model year (with check-digit validation).
- **Offline code lookup** - search by code or keyword, filter by system and brand. Unknown codes still get a meaningful explanation built from the code structure.
- **History** - every scan is saved in your browser only; export JSON or print a report.
- **Simulator** with eight preset vehicles and protocol-correct framing (CAN ISO-TP multi-frame, K-line headers with checksums), so the real parser is exercised.
- Dark "instrument cluster" theme plus a light theme, responsive layout (sidebar on desktop, bottom tab bar with a More menu under 768 px), keyboard accessible, optional raw ELM327 console for advanced users.

## Offline code database

| Set | Entries | Notes |
|---|---|---|
| Generic (SAE J2012 style) | 2126 | P0xxx, P2xxx, P3xxx, C0xxx, B0xxx, U0xxx including O2 sensors, misfire, VVT, fuel, EVAP, EGR, catalyst, transmission, DPF/SCR, hybrid, network |
| Korean (Hyundai, Kia, Genesis) | 38 | Manufacturer codes plus brand-specific guidance on standard codes |
| German (VW group, BMW/Mini, Mercedes-Benz, Opel) | 43 | VAG P1xxx codes, BMW DME codes, brand notes |
| Japanese (Toyota/Lexus, Honda/Acura, Nissan/Infiniti, Mazda, Subaru, Mitsubishi, Suzuki) | 61 | Manufacturer-defined P1xxx codes plus brand notes |
| American (GM, Ford, Chrysler group, Tesla) | 31 | Manufacturer codes and brand notes |
| European (Renault, PSA, Fiat, Volvo, Jaguar Land Rover) | 13 | Manufacturer codes and brand notes |
| Chinese (MG, Chery, Geely, BYD, Great Wall / Haval, Changan, JAC) | 38 | Brand guidance on standard codes, grouped by engine family (turbo petrol, diesel, hybrid). Chinese manufacturer-defined codes are not included because they are not reliably documented outside dealer tools |

No offline list covers every manufacturer-specific code (mostly P1xxx, C1xxx, B1xxx and U1xxx). Codes without an entry are explained from their structure, and the app says so. A meaning that belongs to another brand is never shown as if it applied to your car.

Manufacturer-specific meanings differ by brand, model and year. Treat them as guidance and confirm against the service information for your exact vehicle.

## Supported hardware, protocols and brands

- **Adapters**: any USB ELM327-compatible adapter - OBDLink SX/EX, vLinker FS, genuine ELM327, and FTDI / CH340 based clones. Bluetooth adapters work as listed here. Wi-Fi adapters cannot be reached from a browser.

| Adapter | Computer (Chrome, Edge) | Android (Chrome) | iPhone / iPad |
|---|---|---|---|
| USB | Web Serial | WebUSB with an OTG cable (FTDI, CP210x, CH340) | no |
| Classic Bluetooth (paired) | Web Serial, as a COM port | Web Serial | no |
| Bluetooth LE | Web Bluetooth | Web Bluetooth | no |
| None: simulator, lookup, sound analysis, tuning files | yes | yes | yes |

The Bluetooth and WebUSB connections were tested with simulated devices only, not with real adapters.
- **Protocols**: ISO 9141-2, ISO 14230-4 (KWP 5-baud/fast), SAE J1850 PWM/VPW, ISO 15765-4 CAN 11/29-bit at 250/500 kbaud.
- **Brands**: Hyundai, Kia, Genesis, Daewoo, SsangYong; Volkswagen, Audi, Skoda, Seat, Cupra, Smart, Porsche, BMW, Mini, Mercedes-Benz, Opel; Toyota, Lexus, Honda, Acura, Nissan, Infiniti, Mazda, Subaru, Mitsubishi, Suzuki, Isuzu, Daihatsu; MG (SAIC and 2002–2005 MG Rover), Chery, Geely, BYD, Great Wall / Haval, Changan, JAC, Dongfeng, BAIC, GAC, FAW / Bestune, Brilliance, Jetour, Exeed / Omoda / Jaecoo, Hongqi, Lynk & Co / Zeekr, Lifan, Haima, Maxus; Chevrolet, GMC, Cadillac, Buick, Ford, Lincoln, Jeep, Dodge, Chrysler, Ram, Pontiac, Saturn, Hummer, Mercury, Tesla; Renault, Dacia, Peugeot, Citroen, Fiat, Alfa Romeo, Volvo, Land Rover, Jaguar, DS, Lancia, Saab, Maserati, Ferrari, Lamborghini, Bentley, Rolls-Royce, Aston Martin, McLaren, Lotus; Lada, Tata, Mahindra, Proton, Perodua, Iran Khodro, Saipa. The makes added last have no manufacturer-specific code meanings yet, only generic codes. BMW and Mini modules are read with extended addressing (`ATCEA`), which some clones lack. Other makes work for generic OBD2 codes.
- **Browsers**: Chrome or Edge on a computer, Chrome on Android. Other browsers cannot reach an adapter; everything that needs none still works there.

## Run it

```bash
npm install
npm run dev        # development server
npm run build      # type-check and production build into dist/
npm run preview    # serve the production build
npm test           # unit and component tests (Vitest)
npm run typecheck  # TypeScript
npm run lint       # ESLint
```

The build uses relative asset paths (`base: './'`) and a hash router, so `dist/` can be hosted on any static host (GitHub Pages, S3, Netlify...). Web Serial requires a secure context (HTTPS or `http://localhost`); opening `index.html` from `file://` will not work.

## Connecting the USB adapter

1. **Drivers.** Most adapters work out of the box on Linux, macOS and recent Windows. Cheap clones with a **CH340/CH341** chip need the WCH driver on older Windows/macOS; **FTDI** based adapters need the FTDI VCP driver on older systems. If the adapter does not show up as a serial port, install the matching driver and re-plug it.
2. **Plug in.** Insert the adapter into the OBD2 port (usually under the dashboard, driver side) and switch the **ignition ON** (engine off is fine for reading and clearing).
3. **Open the app in Chrome or Edge** (desktop) over `https://` or `http://localhost`.
4. Go to **Connect**, choose *USB or paired Bluetooth adapter*, keep the baud rate at **38400** (the default for most ELM327 adapters; try 115200 for OBDLink/vLinker or 500000 for some), choose the vehicle's region/make/year (or tick auto-detect from VIN) and press **Connect**. The browser asks you to pick the serial port.
5. The checklist shows: open port, reset adapter, detect protocol, read VIN. Protocol search on K-line cars can take up to ~10 seconds.

If it fails: check the ignition is ON, re-seat the adapter, try another baud rate, and make sure no other program (a phone app, serial monitor) is holding the port.

## Using the simulator

On the Connect page press **Try the simulator** (or pick *Simulator* in step 1 and choose a vehicle): 2015 Hyundai Elantra (CAN), 2006 Kia Sorento (KWP), 2012 VW Golf (CAN, two OBD ECUs), 2004 Toyota Corolla (ISO 9141-2), 2018 BMW 320i (CAN), 2010 Honda Civic (CAN), 2021 MG ZS (CAN) and 2014 Honda Accord (CAN 29-bit). Clearing codes really clears the simulated codes. In the simulator, permanent codes are cleared as well, as if the repair and drive cycle had been completed.

## Sound & vibration analysis

1. Record 10-30 seconds with a voice recorder at high quality, close to the noise, at steady engine or road speed. While driving, let a passenger record.
2. On **Sound & Vibration**, describe how it was recorded (situation, cylinders, rpm; plus road speed, tyre size and driven wheels while driving). Live rpm and speed can be taken over from the connected car.
3. Press *Record now*, or upload the file (WAV, MP3, M4A, OGG... whatever the browser can decode). It is analysed in the browser and never uploaded to a server.

The result lists matching faults with the evidence, causes, ordered checks and a "can I drive?" answer, the amplitude spectrum (optionally A-weighted) with rotation orders marked, the strongest peaks, and a troubleshooting chart of 22 faults with the frequencies expected for that car and speed.

Limits:

- Only idle faults were checked on real cars. All driving faults (wheels, bearings, driveline, brakes) were tested with **simulated** sounds only.
- A trained model supports the rules for four classes: normal, misfire, tappet noise and belt noise. In tests that left out whole groups of similar recordings it found 85 % of tappet noises, 78 % of belt noises and only 33 % of misfires. It reported a fault on 0 of 320 normally running fleet cars and on 17 % of normal phone recordings. Rules and model together flag a possible fault on about 6 % of the fleet cars and 16 % of the normal phone recordings (measured on the data used for calibration).
- The faulty recordings all come from one public collection, so results on other phones and cars can be worse. When a recording is unlike the training data, the model gives no verdict.
- Recordings with a confirmed cause can be saved. Only their measured values are kept, on the device, and new recordings are compared with them.
- Training data: real engine recordings from [Zenodo 18777405](https://zenodo.org/records/18777405) (CC BY 4.0) and the [RashmiKarunarathne/MyDataSet](https://huggingface.co/datasets/RashmiKarunarathne/MyDataSet) collection, whose page states no licence. The repository contains no audio, only model weights. Clarify the licence before commercial use.
- The match strength describes how well a sound fits a signature. It is not a probability.
- Phone microphones are weak below about 50-80 Hz, where wheel and idle orders are. A missing peak there does not rule a fault out.
- Levels are not calibrated, so recordings from different phones or distances cannot be compared by loudness.

## Tuning studio

1. Open the calibration file (`.bin`). On engine computers that allow the standard service `23`, it can be read through the adapter. Most cars since about 2005 refuse this, and the app does not bypass the protection: read the file with a flash tool instead.
2. Load the TunerPro definition (`.xdf`) for exactly this software version. Without one, *Find maps* lists candidates whose purpose and scale you have to assign.
3. Edit cells by hand (percent, add, set, interpolate, undo), or enter the engine data and calculate a tune. The increase is limited by mean cylinder pressure, power per cylinder, fuel, gearbox and the goal, whichever comes first. It is refused when engine faults are stored or required maps are missing.
4. Save the modified file and the change report.

Limits:

- The automatic tune is a conservative calculation. It was tested with an invented file, **never on a real engine or dynamometer**.
- The app does not write to engine computers. A checksum is corrected only when a simple one is recognised in the original; otherwise the flash tool has to do it.
- Emission control (EGR, DPF, catalyst, AdBlue), fault monitoring and protection maps are not changed automatically, and the app has no function to switch fault codes off.

## Mileage check

Reads the standard odometer value (PID A6, mostly cars from 2019), the cluster value on Volkswagen group, Hyundai / Kia / Genesis, Ford / Lincoln and Nissan / Infiniti cars, distance and time counters, and the VIN in each module. The cluster identifiers are **not official** and were not checked on real cars; those for Ford and Nissan are the least certain. A difference is a reason to investigate, not proof. The app cannot change a mileage.

## Safety notes

- Clearing codes does **not** fix the fault; the code returns if the problem persists.
- Clearing resets the readiness monitors and erases freeze-frame data. The car may fail an emissions inspection until a full drive cycle completes.
- Clear codes only with the **ignition ON and the engine OFF**. **Never operate the app while driving.**
- Module reading (ABS, airbag, body) works only on CAN cars and only for modules that answer standard UDS or KWP2000 at a known address. The address list has not been verified on every model. Older K-line cars need manufacturer tools for those modules.
- Do not probe airbag (SRS) circuits yourself; use a qualified technician.
- This app reads data and clears codes. It does not code, adapt or program modules.
- Not affiliated with or endorsed by any vehicle manufacturer. Use at your own risk.

## Project layout

```
src/obd/          transports (Web Serial, Bluetooth LE, WebUSB, Simulator), ELM327 driver, parser, DTC/PID/VIN/UDS logic, service
src/data/         makes + WMI table, DTC knowledge base (generic and per region)
src/diagnosis/    root cause rules of the repair assistant
src/tuning/       map access, XDF import, map finder, checksum, automatic tune
src/vibration/    trained model, audio decoding, FFT, order analysis, troubleshooting chart, simulated sounds
src/state/        React context (connection, codes, live data, console log), history/settings storage
src/components/   UI building blocks (gauges, code cards, dialogs, console, layout)
src/pages/        Connect, Dashboard, Codes, Modules, Live data, Sound & Vibration, Repair, Tuning, Mileage, Lookup, History, Settings
docs/DESIGN.md    design and implementation plan
```

## License

No license has been chosen yet.
