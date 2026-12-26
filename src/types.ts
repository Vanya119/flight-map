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
  /** Регион, если в стране есть города-тёзки. */
  region?: string;
}

export interface Country {
  name: string;
  /** Числовой ISO-код, по нему страна находится на карте мира. */
  isoNum: string;
  continent: string;
  /** Входит в список 195 стран. */
  counted: boolean;
}

export type ModeId = 'plane' | 'train';

/** Поездка на самолёте или поезде. Поля, которых нет у данного транспорта, просто не заполнены. */
export interface Trip {
  id: string;
  from: string;
  to: string;
  /** YYYY-MM-DD */
  date: string;
  number?: string;
  seat?: string;
  /** Класс обслуживания или тип вагона. */
  cabin?: string;
  // Самолёт
  airline?: string;
  aircraft?: string;
  // Поезд
  train?: string;
  carriage?: string;
  /** Точное расстояние, если пользователь его указал. */
  km?: number;
  /** Время в пути, если пользователь его указал. */
  minutes?: number;
}
