// Made by tools/skills.ts. Don't edit.
import type { IndexedSkill } from '../../shared/agent/pick.ts'
import { skill as background_agent } from './background_agent/skill.ts'
import { skill as calculator } from './calculator/skill.ts'
import { skill as crypto_price } from './crypto_price/skill.ts'
import { skill as currency } from './currency/skill.ts'
import { skill as dictionary } from './dictionary/skill.ts'
import { skill as earthquakes } from './earthquakes/skill.ts'
import { skill as smart_home } from './smart_home/skill.ts'
import { skill as space_station } from './space_station/skill.ts'
import { skill as time } from './time/skill.ts'
import { skill as vulnerabilities } from './vulnerabilities/skill.ts'
import { skill as weather } from './weather/skill.ts'
import { skill as wikipedia } from './wikipedia/skill.ts'

export const skills: IndexedSkill[] = [
  { ...{"name":"background_agent","description":"Hands a longer job to an agent that works in the background while the chat goes on.","keywords":["in the background","background agent","start an agent","spawn an agent","new agent","while i","agent to"],"hosts":[],"needs":["agents"]}, skill: background_agent },
  { ...{"name":"calculator","description":"Works out sums exactly, including percentages, powers and roots.","keywords":["calculate","percent","%","plus","minus","times","divided by","multiplied by","square root","+","*","×","÷","sum of"],"hosts":[],"needs":[]}, skill: calculator },
  { ...{"name":"crypto_price","description":"Tells the price of a cryptocurrency and how it changed in a day.","keywords":["bitcoin","btc","ethereum","eth","solana","crypto","coin","dogecoin","token price"],"hosts":["api.coingecko.com"],"needs":[]}, skill: crypto_price },
  { ...{"name":"currency","description":"Converts money between about 160 currencies at today's rate.","keywords":["exchange rate","currency","convert","naira","dollar","euro","pound","yen","rupee","usd","eur","gbp","ngn","in dollars","in euros"],"hosts":["open.er-api.com"],"needs":[]}, skill: currency },
  { ...{"name":"dictionary","description":"Explains English words.","keywords":["definition","define","meaning of","synonym","what does the word","dictionary"],"hosts":["api.dictionaryapi.dev"],"needs":[]}, skill: dictionary },
  { ...{"name":"earthquakes","description":"Lists recent earthquakes anywhere in the world.","keywords":["earthquake","quake","seismic"],"hosts":["earthquake.usgs.gov"],"needs":[]}, skill: earthquakes },
  { ...{"name":"smart_home","description":"Finds and controls lights, plugs, switches and fans at home. Use for requests such as \"turn off the bedroom lights\", \"set the fan to 3\" or \"connect my Hue bridge\".","keywords":["lights","light","lamp","plug","fan","switch on","switch off","turn on","turn off","bulb","dim"],"hosts":["api.developer.atomberg-iot.com"],"needs":["lan","secrets","store"]}, skill: smart_home },
  { ...{"name":"space_station","description":"Tells where the International Space Station is now.","keywords":["space station","iss"],"hosts":["api.wheretheiss.at"],"needs":[]}, skill: space_station },
  { ...{"name":"time","description":"Tells the time and date anywhere, and counts the days between dates.","keywords":["time","date","day is it","today","timezone","time zone","how many days","how long until","days until","days since"],"hosts":[],"needs":[]}, skill: time },
  { ...{"name":"vulnerabilities","description":"Looks up known security holes (CVEs) in software.","keywords":["cve","vulnerability","vulnerabilities","security hole","exploit"],"hosts":["services.nvd.nist.gov"],"needs":[]}, skill: vulnerabilities },
  { ...{"name":"weather","description":"Tells the weather now and the forecast for up to a week, anywhere.","keywords":["weather","forecast","rain","raining","temperature","how hot","how cold","umbrella","sunny","snow","humidity","wind"],"hosts":["geocoding-api.open-meteo.com","api.open-meteo.com"],"needs":[]}, skill: weather },
  { ...{"name":"wikipedia","description":"Looks up people, places, events and ideas in Wikipedia.","keywords":["wikipedia","who is","who was","who are","what is a","what is an","what was","look up","tell me about","history of","population of","president of"],"hosts":["en.wikipedia.org"],"needs":[]}, skill: wikipedia },
]
