// Aircraft reference data. Values are rounded figures from manufacturers' public
// specification pages / airport planning documents and vary by configuration, engine
// and operator. They are reference information only — not certified performance data.
export interface AircraftType {
  icao: string; name: string; maker: string; category: 'Narrow-body' | 'Wide-body' | 'Regional' | 'Cargo' | 'Business jet' | 'Turboprop' | 'General aviation';
  wtc: 'L' | 'M' | 'H' | 'J'; engines: string; mtowKg: number; rangeNm: number; ceilingFt: number;
  cruise: string; lengthM: number; spanM: number; seats: string; firstFlight: number; cruiseKtas: number; typicalFL: number;
}

const A = (icao: string, name: string, maker: string, category: AircraftType['category'], wtc: AircraftType['wtc'], engines: string,
  mtowKg: number, rangeNm: number, ceilingFt: number, cruise: string, lengthM: number, spanM: number, seats: string, firstFlight: number, cruiseKtas: number, typicalFL: number): AircraftType =>
  ({ icao, name, maker, category, wtc, engines, mtowKg, rangeNm, ceilingFt, cruise, lengthM, spanM, seats, firstFlight, cruiseKtas, typicalFL });

export const AIRCRAFT: AircraftType[] = [
  A('A20N', 'A320neo', 'Airbus', 'Narrow-body', 'M', '2 × CFM LEAP-1A or PW1100G', 79000, 3400, 39800, 'M0.78', 37.57, 35.8, '150–194', 2014, 450, 360),
  A('A21N', 'A321neo', 'Airbus', 'Narrow-body', 'M', '2 × CFM LEAP-1A or PW1100G', 97000, 4000, 39800, 'M0.78', 44.51, 35.8, '180–244', 2016, 450, 350),
  A('A320', 'A320ceo', 'Airbus', 'Narrow-body', 'M', '2 × CFM56-5B or IAE V2500', 78000, 3300, 39800, 'M0.78', 37.57, 34.1, '150–180', 1987, 450, 360),
  A('A319', 'A319ceo', 'Airbus', 'Narrow-body', 'M', '2 × CFM56-5B or IAE V2500', 75500, 3750, 39800, 'M0.78', 33.84, 34.1, '124–156', 1995, 450, 360),
  A('A332', 'A330-200', 'Airbus', 'Wide-body', 'H', '2 × CF6-80E1 / PW4000 / Trent 700', 242000, 7250, 41450, 'M0.82', 58.82, 60.3, '220–260', 1997, 470, 370),
  A('A339', 'A330-900neo', 'Airbus', 'Wide-body', 'H', '2 × Rolls-Royce Trent 7000', 251000, 7200, 41450, 'M0.82', 63.66, 64.0, '260–300', 2017, 470, 380),
  A('A359', 'A350-900', 'Airbus', 'Wide-body', 'H', '2 × Rolls-Royce Trent XWB-84', 283000, 8100, 43100, 'M0.85', 66.8, 64.75, '300–350', 2013, 488, 390),
  A('A35K', 'A350-1000', 'Airbus', 'Wide-body', 'H', '2 × Rolls-Royce Trent XWB-97', 322000, 8700, 41450, 'M0.85', 73.79, 64.75, '350–410', 2016, 488, 380),
  A('A388', 'A380-800', 'Airbus', 'Wide-body', 'J', '4 × Trent 900 or GP7200', 575000, 8000, 43000, 'M0.85', 72.72, 79.75, '500–850', 2005, 488, 370),
  A('B737', '737-700', 'Boeing', 'Narrow-body', 'M', '2 × CFM56-7B', 70080, 3010, 41000, 'M0.785', 33.6, 35.8, '126–149', 1997, 453, 370),
  A('B738', '737-800', 'Boeing', 'Narrow-body', 'M', '2 × CFM56-7B', 79016, 2935, 41000, 'M0.785', 39.5, 35.8, '162–189', 1997, 453, 360),
  A('B38M', '737 MAX 8', 'Boeing', 'Narrow-body', 'M', '2 × CFM LEAP-1B', 82191, 3550, 41000, 'M0.79', 39.52, 35.92, '162–210', 2016, 453, 370),
  A('B788', '787-8', 'Boeing', 'Wide-body', 'H', '2 × GEnx-1B or Trent 1000', 227930, 7305, 43000, 'M0.85', 56.7, 60.1, '242–248', 2009, 488, 390),
  A('B789', '787-9', 'Boeing', 'Wide-body', 'H', '2 × GEnx-1B or Trent 1000', 254011, 7565, 43000, 'M0.85', 62.8, 60.1, '290–296', 2013, 488, 390),
  A('B78X', '787-10', 'Boeing', 'Wide-body', 'H', '2 × GEnx-1B or Trent 1000', 254011, 6330, 41100, 'M0.85', 68.3, 60.1, '318–336', 2017, 488, 380),
  A('B772', '777-200ER', 'Boeing', 'Wide-body', 'H', '2 × GE90 / PW4000 / Trent 800', 297550, 7065, 43100, 'M0.84', 63.7, 60.9, '300–320', 1996, 482, 360),
  A('B77W', '777-300ER', 'Boeing', 'Wide-body', 'H', '2 × GE90-115B', 351534, 7370, 43100, 'M0.84', 73.86, 64.8, '350–400', 2003, 482, 350),
  A('B744', '747-400', 'Boeing', 'Wide-body', 'H', '4 × CF6-80C2 / PW4056 / RB211-524', 396890, 7260, 45100, 'M0.855', 70.6, 64.4, '416–524', 1988, 490, 350),
  A('B77F', '777 Freighter', 'Boeing', 'Cargo', 'H', '2 × GE90-110B1L', 347815, 4970, 43100, 'M0.84', 63.7, 64.8, 'Cargo (≈102 t payload)', 2008, 482, 340),
  A('B748', '747-8F', 'Boeing', 'Cargo', 'H', '4 × GEnx-2B', 447700, 4120, 43100, 'M0.845', 76.3, 68.4, 'Cargo (≈137 t payload)', 2010, 490, 340),
  A('E190', 'E190', 'Embraer', 'Regional', 'M', '2 × GE CF34-10E', 51800, 2450, 41000, 'M0.78', 36.24, 28.72, '96–114', 2004, 447, 350),
  A('CRJ9', 'CRJ900', 'Bombardier / MHI', 'Regional', 'M', '2 × GE CF34-8C5', 38330, 1550, 41000, 'M0.78', 36.2, 24.9, '76–90', 2001, 447, 350),
  A('AT76', 'ATR 72-600', 'ATR', 'Turboprop', 'M', '2 × PW127M', 23000, 825, 25000, '275 kt TAS', 27.17, 27.05, '68–78', 2009, 275, 220),
  A('DH8D', 'Dash 8-400', 'De Havilland Canada', 'Turboprop', 'M', '2 × PW150A', 30481, 1100, 27000, '360 kt TAS', 32.8, 28.4, '68–90', 1998, 360, 250),
  A('GLF6', 'Gulfstream G650ER', 'Gulfstream', 'Business jet', 'M', '2 × Rolls-Royce BR725', 47600, 7500, 51000, 'M0.85', 30.41, 30.36, '11–19', 2009, 488, 450),
  A('GL7T', 'Global 7500', 'Bombardier', 'Business jet', 'M', '2 × GE Passport', 52286, 7700, 51000, 'M0.85', 33.8, 31.7, '14–19', 2016, 488, 450),
  A('C68A', 'Citation Latitude', 'Cessna', 'Business jet', 'M', '2 × PW306D1', 13971, 2700, 45000, '446 kt TAS', 18.97, 22.05, '6–9', 2014, 446, 430),
  A('C25C', 'Citation CJ4', 'Cessna', 'Business jet', 'L', '2 × Williams FJ44-4A', 7761, 2165, 45000, '451 kt TAS', 16.26, 15.49, '7–10', 2008, 451, 430),
  A('PC12', 'PC-12 NGX', 'Pilatus', 'Turboprop', 'L', '1 × PT6E-67XP', 4740, 1803, 30000, '290 kt TAS', 14.4, 16.28, '6–9', 1991, 290, 260),
  A('C172', '172S Skyhawk', 'Cessna', 'General aviation', 'L', '1 × Lycoming IO-360', 1157, 640, 14000, '124 kt TAS', 8.28, 11.0, '4', 1955, 124, 65),
];

export const aircraftByIcao = (c: string) => AIRCRAFT.find(a => a.icao === c.toUpperCase());
export const WTC_NAME = { L: 'Light', M: 'Medium', H: 'Heavy', J: 'Super' } as const;
export const AIRCRAFT_SOURCE = 'Rounded figures from manufacturers’ public specifications. Reference only; not certified performance data.';
