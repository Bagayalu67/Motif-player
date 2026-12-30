// 给歌曲评论点赞 / 取消点赞（需要登录）
// 参数：cid（评论 ID）、t（1 点赞 / 0 取消）、mixsongid 或 special_id（评论池 ID）
const commentMusic = require('./comment_music');
const {
  firstValue,
  badRequest,
  buildCommentLikeConfig,
  resolveCommentCode,
  extractResolvedResource,
} = require('./_comment');

module.exports = async (params, useAxios) => {
  const cid = firstValue(params.cid, params.comment_id);
  if (!cid) return badRequest('cid（评论 ID）不能为空');

  const t = Number(firstValue(params.t, 1)) === 0 ? 0 : 1;
  const mixsongid = firstValue(params.mixsongid, params.album_audio_id);
  let specialId = firstValue(params.special_id, params.childrenid);

  if (!specialId && mixsongid) {
    const lookupResponse = await commentMusic({ ...params, mixsongid, page: 1, pagesize: 1 }, useAxios);
    specialId = extractResolvedResource(lookupResponse).id;
  }
  if (!specialId) return badRequest('无法解析评论资源 special_id，请传入 mixsongid 或 special_id');

  return useAxios(
    buildCommentLikeConfig(
      { ...params, special_id: specialId, cid, t },
      resolveCommentCode(params)
    )
  );
};
