const mobileUserAgent = /\b(?:Android|iPhone|iPad|iPod|Mobile|BlackBerry|BB10|webOS|Kindle|Silk)\b/i;

function requireExamDesktop(req, res, next) {
  const mobile = req.get('Sec-CH-UA-Mobile') === '?1' ||
    /^"?(?:Android|iOS)"?$/i.test(req.get('Sec-CH-UA-Platform') || '') ||
    mobileUserAgent.test(req.get('User-Agent') || '');

  if (!mobile) return next();

  return res.status(403).json({
    success: false,
    code: 'EXAM_DESKTOP_REQUIRED',
    message: 'Please open the exam on a laptop or desktop computer.',
  });
}

module.exports = { requireExamDesktop };
