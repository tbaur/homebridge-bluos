## Description

In a few sentences: what did you change, and why?

## Type of Change

- [ ] Bug fix (fixes a problem and doesn't break anything)
- [ ] New feature (adds something and doesn't break anything)
- [ ] Breaking change (a fix or feature that changes how something existing works)
- [ ] Documentation update

## Testing

- [ ] I added or updated tests
- [ ] All the tests pass (`npm test`)
- [ ] The linter passes (`npm run lint`)
- [ ] I tested it on real hardware, if it changes what the plugin sends to a player or how it reads a response (say which model and firmware)

## Checklist

- [ ] The code follows the existing style
- [ ] I reviewed the code myself
- [ ] I added comments where the logic is complex
- [ ] I updated the documentation, if it needed it
- [ ] I rebuilt `dist/` and committed it (`npm run build`). CI fails if it doesn't match `src/`
- [ ] Accessories keep their identity, or I explained below what happens to them (with a new identity, HomeKit creates the accessory again, and it loses its room and automations)
- [ ] The PR title is a Conventional Commit (release-please writes CHANGELOG.md, so don't edit it by hand)

## Related Issues

Closes #

## Additional Notes

Anything else that a reviewer should know.
