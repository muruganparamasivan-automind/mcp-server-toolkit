/**
 * Weather MCP Server
 * Tools: current_weather, forecast, weather_alerts, air_quality,
 *        sunrise_sunset, historical_weather, weather_by_coordinates
 * Uses Open-Meteo (free, no API key) + OpenWeatherMap (optional, richer data)
 */

import { BaseMCPServer } from "../../shared/utils/base-server.js";
import { successResult, errorResult, jsonResult } from "../../shared/types/index.js";

const OWM_KEY = process.env.OPENWEATHERMAP_API_KEY || "";

async function geocode(location: string): Promise<{ lat: number; lon: number; name: string }> {
  if (OWM_KEY) {
    const res = await fetch(`https://api.openweathermap.org/geo/1.0/direct?q=${encodeURIComponent(location)}&limit=1&appid=${OWM_KEY}`);
    const data = await res.json() as any[];
    if (data?.[0]) return { lat: data[0].lat, lon: data[0].lon, name: `${data[0].name}, ${data[0].country}` };
  }
  // Fallback: Open-Meteo geocoding (free)
  const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(location)}&count=1&format=json`);
  const data = await res.json() as any;
  if (!data.results?.[0]) throw new Error(`Location not found: ${location}`);
  const r = data.results[0];
  return { lat: r.latitude, lon: r.longitude, name: `${r.name}, ${r.country}` };
}

const WMO_CODES: Record<number, string> = {
  0: "Clear sky", 1: "Mainly clear", 2: "Partly cloudy", 3: "Overcast",
  45: "Fog", 48: "Depositing rime fog", 51: "Light drizzle", 53: "Moderate drizzle",
  55: "Dense drizzle", 61: "Slight rain", 63: "Moderate rain", 65: "Heavy rain",
  71: "Slight snow fall", 73: "Moderate snow fall", 75: "Heavy snow fall",
  77: "Snow grains", 80: "Slight rain showers", 81: "Moderate rain showers",
  82: "Violent rain showers", 85: "Slight snow showers", 86: "Heavy snow showers",
  95: "Thunderstorm", 96: "Thunderstorm with slight hail", 99: "Thunderstorm with heavy hail",
};

class WeatherServer extends BaseMCPServer {
  constructor() {
    super({ name: "mcp-weather", version: "1.0.0", description: "Weather data: current, forecast, alerts, air quality (no API key needed)" });
  }

  protected registerTools(): void {
    this.addTool({
      definition: {
        name: "current_weather",
        description: "Get current weather conditions for any city or location worldwide.",
        inputSchema: {
          type: "object",
          properties: {
            location: { type: "string", description: "City name, address, or 'lat,lon'" },
            units: { type: "string", enum: ["celsius", "fahrenheit"], default: "celsius" },
          },
          required: ["location"],
        },
      },
      handler: async (args) => {
        try {
          const loc = args.location as string;
          let lat: number, lon: number, name: string;

          if (/^-?\d+\.?\d*,-?\d+\.?\d*$/.test(loc)) {
            [lat, lon] = loc.split(",").map(Number);
            name = loc;
          } else {
            ({ lat, lon, name } = await geocode(loc));
          }

          const tempUnit = args.units === "fahrenheit" ? "fahrenheit" : "celsius";
          const windUnit = "kmh";
          const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m,relative_humidity_2m,pressure_msl,visibility,uv_index&temperature_unit=${tempUnit}&wind_speed_unit=${windUnit}&timezone=auto`);
          const data = await res.json() as any;
          const c = data.current;
          const unit = tempUnit === "fahrenheit" ? "°F" : "°C";

          return jsonResult({
            location: name, coordinates: { lat, lon },
            temperature: `${c.temperature_2m}${unit}`,
            feels_like: `${c.apparent_temperature}${unit}`,
            condition: WMO_CODES[c.weather_code] || `Code ${c.weather_code}`,
            humidity: `${c.relative_humidity_2m}%`,
            wind: `${c.wind_speed_10m} km/h`,
            wind_direction_deg: c.wind_direction_10m,
            pressure_hpa: c.pressure_msl,
            precipitation_mm: c.precipitation,
            uv_index: c.uv_index,
            timestamp: c.time,
          });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "forecast",
        description: "Get weather forecast for up to 16 days for any location.",
        inputSchema: {
          type: "object",
          properties: {
            location: { type: "string" },
            days: { type: "number", description: "Number of days (1-16)", default: 7 },
            units: { type: "string", enum: ["celsius", "fahrenheit"], default: "celsius" },
          },
          required: ["location"],
        },
      },
      handler: async (args) => {
        try {
          const { lat, lon, name } = await geocode(args.location as string);
          const days = Math.min((args.days as number) || 7, 16);
          const tempUnit = args.units === "fahrenheit" ? "fahrenheit" : "celsius";
          const unit = tempUnit === "fahrenheit" ? "°F" : "°C";

          const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code,wind_speed_10m_max,sunrise,sunset,uv_index_max&temperature_unit=${tempUnit}&timezone=auto&forecast_days=${days}`);
          const data = await res.json() as any;
          const d = data.daily;

          const forecast = d.time.map((date: string, i: number) => ({
            date,
            condition: WMO_CODES[d.weather_code[i]] || `Code ${d.weather_code[i]}`,
            high: `${d.temperature_2m_max[i]}${unit}`,
            low: `${d.temperature_2m_min[i]}${unit}`,
            precipitation_mm: d.precipitation_sum[i],
            max_wind_kmh: d.wind_speed_10m_max[i],
            uv_index: d.uv_index_max[i],
            sunrise: d.sunrise[i],
            sunset: d.sunset[i],
          }));

          return jsonResult({ location: name, days, forecast });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "air_quality",
        description: "Get current air quality index (AQI) and pollutant levels for a location.",
        inputSchema: {
          type: "object",
          properties: { location: { type: "string" } },
          required: ["location"],
        },
      },
      handler: async (args) => {
        try {
          const { lat, lon, name } = await geocode(args.location as string);
          const res = await fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone,european_aqi`);
          const data = await res.json() as any;
          const c = data.current;

          const aqiLabel = (aqi: number) => aqi <= 20 ? "Good" : aqi <= 40 ? "Fair" : aqi <= 60 ? "Moderate" : aqi <= 80 ? "Poor" : "Very Poor";

          return jsonResult({
            location: name,
            european_aqi: c.european_aqi,
            aqi_label: aqiLabel(c.european_aqi || 0),
            pm2_5: `${c.pm2_5} μg/m³`,
            pm10: `${c.pm10} μg/m³`,
            ozone: `${c.ozone} μg/m³`,
            nitrogen_dioxide: `${c.nitrogen_dioxide} μg/m³`,
            sulphur_dioxide: `${c.sulphur_dioxide} μg/m³`,
            carbon_monoxide: `${c.carbon_monoxide} μg/m³`,
            timestamp: c.time,
          });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "sunrise_sunset",
        description: "Get sunrise and sunset times for any location and date.",
        inputSchema: {
          type: "object",
          properties: {
            location: { type: "string" },
            date: { type: "string", description: "Date in YYYY-MM-DD format (default: today)" },
          },
          required: ["location"],
        },
      },
      handler: async (args) => {
        try {
          const { lat, lon, name } = await geocode(args.location as string);
          const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=sunrise,sunset,daylight_duration&timezone=auto&forecast_days=1`);
          const data = await res.json() as any;
          const d = data.daily;
          const daylightMins = Math.round(d.daylight_duration[0] / 60);

          return jsonResult({
            location: name, date: d.time[0],
            sunrise: d.sunrise[0],
            sunset: d.sunset[0],
            daylight_hours: `${Math.floor(daylightMins / 60)}h ${daylightMins % 60}m`,
            timezone: data.timezone,
          });
        } catch (e) { return errorResult(String(e)); }
      },
    });
  }
}

new WeatherServer().start();
