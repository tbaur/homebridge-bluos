/**
 * Copyright (c) 2026 tbaur
 *
 * Licensed under the Apache License, Version 2.0
 * See LICENSE file for full license text
 *
 * The state lines: one per accessory for its first reading, marked `(initial)`,
 * and one per change made outside HomeKit after that, marked `(external)`. A
 * HomeKit write logs itself, so its own result must not produce a second line,
 * and a reading that changes nothing must produce none at all.
 */

import { BatteryAccessory } from '../../src/devices/battery-accessory'
import { MuteAccessory } from '../../src/devices/mute-accessory'
import { RebootAccessory } from '../../src/devices/reboot-accessory'
import { VolumeAccessory } from '../../src/devices/volume-accessory'
import { VolumePresetAccessory } from '../../src/devices/volume-preset-accessory'
import { SLIDER_COALESCE_MS } from '../../src/settings'
import { harness, observation } from '../helpers/hap'

/** Only the info lines, which is where the state lines are written. */
function infoLines(calls: readonly string[]): string[] {
  return calls.filter((line) => line.startsWith('info '))
}

describe('state lines', () => {
  describe('the volume slider', () => {
    it('logs its first reading as initial', () => {
      const test = harness({ displayName: 'Zone One Volume' })
      const accessory = new VolumeAccessory(test)

      accessory.applyObservation(observation({ volume: 35 }), 'startup')

      expect(infoLines(test.log.calls)).toEqual(['info Zone One Volume: 35 (initial)'])
    })

    it('says why a muted player reads zero, and the level it will return to', () => {
      const test = harness({ displayName: 'Zone One Volume' })
      const accessory = new VolumeAccessory(test)

      accessory.applyObservation(
        observation({ volume: 0, muted: true, muteVolume: 42 }),
        'startup',
      )

      expect(infoLines(test.log.calls))
        .toEqual(['info Zone One Volume: 0 (muted, level 42, initial)'])
    })

    it('names the group role, because a member moves when its leader does', () => {
      const leader = harness({ displayName: 'Zone One Volume' })
      const member = harness({ displayName: 'Zone Two Volume' })

      new VolumeAccessory(leader).applyObservation(
        observation({ volume: 30, syncRole: 'primary' }),
        'startup',
      )
      new VolumeAccessory(member).applyObservation(
        observation({ volume: 25, syncRole: 'secondary' }),
        'startup',
      )

      expect(infoLines(leader.log.calls))
        .toEqual(['info Zone One Volume: 30 (group leader, initial)'])
      expect(infoLines(member.log.calls))
        .toEqual(['info Zone Two Volume: 25 (group member, initial)'])
    })

    it('reads fixed output as such', () => {
      const test = harness({ displayName: 'Zone One Volume' })
      const accessory = new VolumeAccessory(test)

      accessory.applyObservation(observation({ volume: undefined, fixedVolume: true }), 'startup')

      expect(infoLines(test.log.calls)).toContain('info Zone One Volume: fixed output (initial)')
    })

    it('logs a change made outside HomeKit as external', () => {
      const test = harness({ displayName: 'Zone One Volume' })
      const accessory = new VolumeAccessory(test)
      accessory.applyObservation(observation({ volume: 35 }), 'startup')

      accessory.applyObservation(observation({ volume: 48 }), 'poll')

      expect(infoLines(test.log.calls)).toEqual([
        'info Zone One Volume: 35 (initial)',
        'info Zone One Volume: 48 (external)',
      ])
    })

    it('stays quiet for a reading that changes nothing it is judged on', () => {
      const test = harness({ displayName: 'Zone One Volume' })
      const accessory = new VolumeAccessory(test)
      accessory.applyObservation(observation({ volume: 35 }), 'startup')

      accessory.applyObservation(observation({ volume: 35, etag: '96' }), 'poll')
      // Joining a group without the level moving is not a volume change.
      accessory.applyObservation(observation({ volume: 35, syncRole: 'secondary' }), 'poll')

      expect(infoLines(test.log.calls)).toEqual(['info Zone One Volume: 35 (initial)'])
    })

    it('does not log a write result, which the write has already logged', () => {
      const test = harness({ displayName: 'Zone One Volume' })
      const accessory = new VolumeAccessory(test)
      accessory.applyObservation(observation({ volume: 35 }), 'startup')

      accessory.applyObservation(observation({ volume: 50 }), 'post-set')
      // The poll that confirms the write is not a change either.
      accessory.applyObservation(observation({ volume: 50 }), 'poll')

      expect(infoLines(test.log.calls)).toEqual(['info Zone One Volume: 35 (initial)'])
    })

    it('still logs its first reading when a write result arrived before it', () => {
      const test = harness({ displayName: 'Zone One Volume' })
      const accessory = new VolumeAccessory(test)

      accessory.applyObservation(observation({ volume: 50 }), 'post-set')
      accessory.applyObservation(observation({ volume: 50 }), 'startup')

      expect(infoLines(test.log.calls)).toEqual(['info Zone One Volume: 50 (initial)'])
    })

    it('logs a change that happened while the player was not answering', () => {
      const test = harness({ displayName: 'Zone One Volume' })
      const accessory = new VolumeAccessory(test)
      accessory.applyObservation(observation({ volume: 35 }), 'startup')
      accessory.noteUnreachable(new Error('connect ETIMEDOUT'))

      accessory.applyObservation(observation({ volume: 20 }), 'poll')

      const lines = infoLines(test.log.calls)
      expect(lines.at(-2)).toMatch(/is responding again$/)
      expect(lines.at(-1)).toBe('info Zone One Volume: 20 (external)')
    })

    it('carries a hosted battery in its line', () => {
      const test = harness({ displayName: 'Zone One Volume', context: { hostsBattery: true } })
      const accessory = new VolumeAccessory(test)

      accessory.applyObservation(
        observation({ volume: 35, battery: { level: 80, charging: true } }),
        'startup',
      )
      // A point of charge is not worth a line; going low is.
      accessory.applyObservation(
        observation({ volume: 35, battery: { level: 79, charging: true } }),
        'poll',
      )
      accessory.applyObservation(
        observation({ volume: 35, battery: { level: 20, charging: false } }),
        'poll',
      )

      expect(infoLines(test.log.calls)).toEqual([
        'info Zone One Volume: 35 (battery 80%, charging, initial)',
        'info Zone One Volume: 35 (battery 20%, low, external)',
      ])
    })

    it('routes its HomeKit write through trackWrite, which marks the zone in flight', async () => {
      jest.useFakeTimers()
      try {
        const test = harness({ displayName: 'Zone One Volume' })
        const accessory = new VolumeAccessory(test)
        accessory.applyObservation(observation({ volume: 35 }), 'startup')
        const tracked: string[] = []
        test.host.trackWrite = async (deviceId, work) => {
          tracked.push(deviceId)
          await work()
        }

        const pending = test.service('Fanv2').getCharacteristic('RotationSpeed').write(50)
        await jest.advanceTimersByTimeAsync(SLIDER_COALESCE_MS + 20)
        await pending

        expect(tracked).toEqual([test.context.deviceId])
        expect(infoLines(test.log.calls)).toEqual([
          'info Zone One Volume: 35 (initial)',
          'info Zone One Volume: SET 50',
        ])
      } finally {
        jest.useRealTimers()
      }
    })
  })

  describe('the mute switch', () => {
    it('logs ON for muted, as the switch shows it', () => {
      const test = harness({ context: { kind: 'mute' }, displayName: 'Zone One Mute' })
      const accessory = new MuteAccessory(test)

      accessory.applyObservation(observation({ muted: true, volume: 0 }), 'startup')
      accessory.applyObservation(observation({ muted: false, volume: 42 }), 'poll')

      expect(infoLines(test.log.calls)).toEqual([
        'info Zone One Mute: ON (initial)',
        'info Zone One Mute: OFF (external)',
      ])
    })

    it('does not log a battery missing from one reading as a change', () => {
      const test = harness({
        context: { kind: 'mute', hostsBattery: true },
        displayName: 'Zone One Mute',
      })
      const accessory = new MuteAccessory(test)
      accessory.applyObservation(
        observation({ battery: { level: 80, charging: false } }),
        'startup',
      )

      accessory.applyObservation(observation({ battery: undefined }), 'poll')
      accessory.applyObservation(
        observation({ battery: { level: 80, charging: false } }),
        'poll',
      )

      expect(infoLines(test.log.calls))
        .toEqual(['info Zone One Mute: OFF (battery 80%, initial)'])
    })

    it('does not log a level change, which is not its state', () => {
      const test = harness({ context: { kind: 'mute' }, displayName: 'Zone One Mute' })
      const accessory = new MuteAccessory(test)
      accessory.applyObservation(observation({ volume: 35 }), 'startup')

      accessory.applyObservation(observation({ volume: 50 }), 'poll')

      expect(infoLines(test.log.calls)).toEqual(['info Zone One Mute: OFF (initial)'])
    })
  })

  describe('a volume preset', () => {
    const presetContext = { kind: 'volumePreset' as const, volume: 30 }

    it('logs whether the player sits at its level, and the level it is at', () => {
      const at = harness({ context: presetContext, displayName: 'Zone One Quiet' })
      const away = harness({ context: presetContext, displayName: 'Zone One Quiet' })

      new VolumePresetAccessory(at).applyObservation(observation({ volume: 30 }), 'startup')
      new VolumePresetAccessory(away).applyObservation(observation({ volume: 57 }), 'startup')

      expect(infoLines(at.log.calls)).toEqual(['info Zone One Quiet: ON (level 30, initial)'])
      expect(infoLines(away.log.calls)).toEqual(['info Zone One Quiet: OFF (level 57, initial)'])
    })

    it('writes a line arriving at its level and one leaving it, not one per step', () => {
      const test = harness({ context: presetContext, displayName: 'Zone One Quiet' })
      const accessory = new VolumePresetAccessory(test)
      accessory.applyObservation(observation({ volume: 27 }), 'startup')

      for (const volume of [28, 29, 30, 31, 32]) {
        accessory.applyObservation(observation({ volume }), 'poll')
      }

      expect(infoLines(test.log.calls)).toEqual([
        'info Zone One Quiet: OFF (level 27, initial)',
        'info Zone One Quiet: ON (level 30, external)',
        'info Zone One Quiet: OFF (level 31, external)',
      ])
    })

    it('says why it is off when the player is muted or fixed', () => {
      const muted = harness({ context: presetContext, displayName: 'Zone One Quiet' })
      const fixed = harness({ context: presetContext, displayName: 'Zone One Quiet' })

      new VolumePresetAccessory(muted).applyObservation(
        observation({ volume: 0, muted: true, muteVolume: 30 }),
        'startup',
      )
      new VolumePresetAccessory(fixed).applyObservation(
        observation({ volume: undefined, fixedVolume: true }),
        'startup',
      )

      expect(infoLines(muted.log.calls)).toEqual(['info Zone One Quiet: OFF (muted, initial)'])
      expect(infoLines(fixed.log.calls))
        .toEqual(['info Zone One Quiet: OFF (fixed output, initial)'])
    })
  })

  describe('a standalone battery', () => {
    it('logs its level, and changes only when charging or low change', () => {
      const test = harness({ context: { kind: 'battery' }, displayName: 'Zone One Battery' })
      const accessory = new BatteryAccessory(test)

      accessory.applyObservation(
        observation({ battery: { level: 80, charging: true } }),
        'startup',
      )
      accessory.applyObservation(
        observation({ battery: { level: 70, charging: false } }),
        'poll',
      )
      accessory.applyObservation(
        observation({ battery: { level: 60, charging: false } }),
        'poll',
      )
      accessory.applyObservation(
        observation({ battery: { level: 19, charging: false } }),
        'poll',
      )

      expect(infoLines(test.log.calls)).toEqual([
        'info Zone One Battery: 80% (charging, initial)',
        'info Zone One Battery: 70% (external)',
        'info Zone One Battery: 19% (low, external)',
      ])
    })

    it('writes no state line for a player with no battery pack', () => {
      const test = harness({ context: { kind: 'battery' }, displayName: 'Zone One Battery' })
      const accessory = new BatteryAccessory(test)

      accessory.applyObservation(observation({ battery: undefined }), 'startup')

      expect(infoLines(test.log.calls)).toEqual([])
    })
  })

  it('does not mark a reboot press as a state write', async () => {
    const test = harness({ context: { kind: 'reboot' }, displayName: 'Zone One Reboot' })
    new RebootAccessory(test)
    const tracked: string[] = []
    test.host.trackWrite = async (deviceId, work) => {
      tracked.push(deviceId)
      await work()
    }

    await test.service('Switch').getCharacteristic('On').write(true)

    expect(test.client.reboot).toHaveBeenCalledTimes(1)
    expect(tracked).toEqual([])
  })

  it('writes no state line for a reboot switch, which holds no state', () => {
    const test = harness({ context: { kind: 'reboot' }, displayName: 'Zone One Reboot' })
    const accessory = new RebootAccessory(test)

    accessory.applyObservation(observation(), 'startup')

    expect(infoLines(test.log.calls)).toEqual([])
  })
})
