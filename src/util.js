export const field = (req, name) => typeof req.body?.[name] === 'string' ? req.body[name].trim() : ''
