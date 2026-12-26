export interface Place {
  code: string;
  name: string;
  nameEn: string;
  country: string;
  lat: number;
  lon: number;
  /** Число действующих аэропортов: чем больше, тем выше город в поиске. */
  weight: number;
  airports: string[];
}

export interface Country {
  name: string;
  /** Числовой ISO-код, по нему страна находится на карте мира. */
  isoNum: string;
  continent: string;
  /** Входит в список 195 стран. */
  counted: boolean;
}

export type Cabin = 'economy' | 'comfort' | 'business' | 'first';

export interface Flight {
  id: string;
  from: string;
  to: string;
  /** YYYY-MM-DD */
  date: string;
  airline?: string;
  number?: string;
  aircraft?: string;
  cabin?: Cabin;
  seat?: string;
}
