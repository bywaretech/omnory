import { badRequest } from './errors.ts';

export const COUNTRIES =
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(
    ' ',
  );

export interface Profile {
  name: string;
  avatar: string | null;
}
export interface RegionPolicy {
  loginCountries: string[];
  backupCountries: string[];
}

const GENERATED_AVATAR =
  /^avatar:v1:(orbit|bloom|dunes|tiles|prism|initials):([0-9]|1[01]):(0|[1-9][0-9]{0,3})$/;

export function profileInput(value: unknown): Profile {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw badRequest('invalid_profile');
  const body = value as Record<string, unknown>;
  const name = typeof body['name'] === 'string' ? body['name'].trim() : '';
  if (
    !name ||
    name.length > 80 ||
    Array.from(name).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  )
    throw badRequest('invalid_profile');
  const avatar = body['avatar'] ?? null;
  if (typeof avatar === 'string' && GENERATED_AVATAR.test(avatar)) return { name, avatar };
  if (avatar !== null) {
    if (
      typeof avatar !== 'string' ||
      avatar.length > 180_000 ||
      !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(avatar)
    )
      throw badRequest('invalid_avatar');
    const bytes = Buffer.from(avatar.slice(avatar.indexOf(',') + 1), 'base64');
    const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    const webp =
      bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
    if (
      !(avatar.startsWith('data:image/png;')
        ? png
        : avatar.startsWith('data:image/jpeg;')
          ? jpeg
          : webp)
    )
      throw badRequest('invalid_avatar');
  }
  return { name, avatar: avatar as string | null };
}

export function policyInput(body: Record<string, unknown>): RegionPolicy {
  const list = (value: unknown) => {
    if (
      !Array.isArray(value) ||
      value.length > COUNTRIES.length ||
      !value.every((v) => typeof v === 'string' && COUNTRIES.includes(v))
    )
      throw badRequest('invalid_countries');
    return [...new Set(value as string[])].sort();
  };
  return {
    loginCountries: list(body['loginCountries']),
    backupCountries: list(body['backupCountries']),
  };
}
