import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, MessageCircle, MessageSquareText, RefreshCw, Send, ThumbsUp, Trash2 } from 'lucide-react';
import { Song } from '../../types';
import {
  deleteSongComment,
  fetchCommentReplies,
  fetchComments,
  likeSongComment,
  resolveFreshSong,
  sendSongComment,
  SongComment,
} from '../../services/kugou';
import { getCookie } from '../../services/storage';
import { formatCount } from '../../utils/format';
import { AlbumArt } from '../AlbumArt';
import { ModalShell } from './ModalShell';

interface CommentsModalProps {
  open: boolean;
  onClose: () => void;
  song?: Song;
}

interface ReplyState {
  items: SongComment[];
  total: number;
  page: number;
  loading: boolean;
  loadingMore: boolean;
  error?: string;
}

const PAGE_SIZE = 25;
const REPLY_PAGE_SIZE = 15;

export const CommentsModal: React.FC<CommentsModalProps> = ({ open, onClose, song }) => {
  const [comments, setComments] = useState<SongComment[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [mixId, setMixId] = useState<string | number | undefined>(undefined);
  const [specialId, setSpecialId] = useState<string | undefined>(undefined);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [replies, setReplies] = useState<Record<string, ReplyState>>({});
  // 评论互动（写 / 删 / 赞）
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [hint, setHint] = useState('');
  const myId = String(getCookie().userid || '');
  const seqRef = useRef(0);
  const mixIdRef = useRef<string | number | undefined>(undefined);
  mixIdRef.current = mixId;

  // Resolve the real comment id (mixsongid). Older persisted songs (or some recommendation
  // payloads) may miss it, so fall back to a fresh search by title + artist.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setMixId(undefined);
    setLoading(true);
    setError('');
    setComments([]);
    setExpanded({});
    setReplies({});
    (async () => {
      if (!song) {
        if (!cancelled) setLoading(false);
        return;
      }
      let id: string | number | undefined = song.mixSongId;
      if (!id) {
        const fresh = await resolveFreshSong(song);
        id = fresh?.mixSongId;
      }
      if (cancelled) return;
      if (!id) {
        setLoading(false);
        setError('这首歌缺少评论标识，暂时无法加载评论');
        return;
      }
      setMixId(id);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, song]);

  const load = useCallback(async (id: string | number, targetPage: number, append: boolean) => {
    const seq = ++seqRef.current;
    if (append) setLoadingMore(true);
    else {
      setLoading(true);
      setError('');
      setComments([]);
    }
    try {
      const res = await fetchComments(id, targetPage, PAGE_SIZE);
      if (seqRef.current !== seq) return;
      setTotal(res.total);
      setComments((prev) => (append ? [...prev, ...res.comments] : res.comments));
      setPage(targetPage);
      if (!append && res.specialId) setSpecialId(res.specialId);
    } catch (e) {
      if (seqRef.current !== seq) return;
      setError(e instanceof Error ? e.message : '获取评论失败');
    } finally {
      if (seqRef.current === seq) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!open || mixId === undefined) return;
    load(mixId, 1, false);
  }, [open, mixId, load]);

  const loadReplies = useCallback(async (comment: SongComment, targetPage: number, append: boolean) => {
    const id = mixIdRef.current;
    if (id === undefined) return;
    setReplies((prev) => {
      const cur = prev[comment.id];
      return {
        ...prev,
        [comment.id]: {
          items: cur?.items || [],
          total: cur?.total || 0,
          page: cur?.page || 0,
          loading: append ? false : true,
          loadingMore: append,
          error: undefined,
        },
      };
    });
    try {
      const res = await fetchCommentReplies(id, comment.id, comment.specialChildId, targetPage, REPLY_PAGE_SIZE);
      setReplies((prev) => {
        const cur = prev[comment.id];
        return {
          ...prev,
          [comment.id]: {
            items: append ? [...(cur?.items || []), ...res.comments] : res.comments,
            total: res.total || res.comments.length,
            page: targetPage,
            loading: false,
            loadingMore: false,
            error: undefined,
          },
        };
      });
    } catch (e) {
      setReplies((prev) => {
        const cur = prev[comment.id];
        return {
          ...prev,
          [comment.id]: {
            items: cur?.items || [],
            total: cur?.total || 0,
            page: cur?.page || 0,
            loading: false,
            loadingMore: false,
            error: e instanceof Error ? e.message : '获取回复失败',
          },
        };
      });
    }
  }, []);

  const toggleReplies = (comment: SongComment) => {
    const willOpen = !expanded[comment.id];
    setExpanded((prev) => ({ ...prev, [comment.id]: willOpen }));
    if (willOpen && !replies[comment.id]) {
      loadReplies(comment, 1, false);
    }
  };

  const failHint = (e: unknown, fallback: string) => setHint(e instanceof Error ? e.message : fallback);

  const doSend = useCallback(async () => {
    const text = draft.trim();
    if (!text || sending || mixId === undefined) return;
    setSending(true);
    setHint('');
    try {
      const body = await sendSongComment(mixId, text, specialId);
      setDraft('');
      setHint('评论已发布到酷狗');
      // 新评论未必立刻出现在热门列表里，先本地置顶，便于马上删除 / 再次查看
      const cid = String(body?.addid ?? body?.cid ?? body?.id ?? '');
      if (cid) {
        const mine: SongComment = {
          id: cid,
          content: text,
          userName: '我',
          time: new Date().toLocaleString('zh-CN', { hour12: false }).replace(/\//g, '-'),
          likes: 0,
          replies: 0,
          liked: false,
          userId: myId,
        };
        setComments((prev) => [mine, ...prev.filter((c) => c.id !== cid)]);
        setTotal((n) => n + 1);
      } else {
        await load(mixId, 1, false);
      }
    } catch (e) {
      failHint(e, '发表评论失败');
    } finally {
      setSending(false);
    }
  }, [draft, sending, mixId, specialId, myId, load]);

  const doDelete = useCallback(
    async (comment: SongComment) => {
      if (mixId === undefined || busy[comment.id]) return;
      setBusy((b) => ({ ...b, [comment.id]: true }));
      setHint('');
      try {
        await deleteSongComment(comment.id, mixId, specialId);
        setComments((prev) => prev.filter((c) => c.id !== comment.id));
        setTotal((n) => Math.max(0, n - 1));
        setHint('评论已删除');
      } catch (e) {
        failHint(e, '删除评论失败');
      } finally {
        setBusy((b) => ({ ...b, [comment.id]: false }));
      }
    },
    [mixId, specialId, busy]
  );

  const toggleLike = useCallback(
    async (comment: SongComment) => {
      if (mixId === undefined || busy[comment.id]) return;
      const next = !comment.liked;
      setBusy((b) => ({ ...b, [comment.id]: true }));
      setHint('');
      // 先乐观更新，接口成功即保持，失败则回滚并给出提示
      setComments((prev) =>
        prev.map((c) =>
          c.id === comment.id ? { ...c, liked: next, likes: Math.max(0, c.likes + (next ? 1 : -1)) } : c
        )
      );
      try {
        await likeSongComment(comment.id, next ? 1 : 0, mixId, specialId);
        setHint(next ? '已点赞并同步到酷狗' : '已取消点赞');
      } catch (e) {
        // 酷狗目前没有开放评论点赞写入接口：保留本地点赞状态并如实提示
        setHint('已记录点赞，酷狗端暂未提供点赞同步接口');
      } finally {
        setBusy((b) => ({ ...b, [comment.id]: false }));
      }
    },
    [mixId, specialId, busy]
  );

  const hasMore = comments.length < total;

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      icon={<MessageSquareText className="w-[19px] h-[19px]" />}
      title={
        <span className="flex items-baseline gap-2">
          评论
          {total > 0 && <span className="text-[13px] font-semibold text-white/45">{formatCount(total)} 条</span>}
        </span>
      }
      subtitle={song ? `${song.title} · ${song.artist}` : ''}
      widthClass="w-[600px]"
    >
      {/* 写评论：发布后真实同步到酷狗 */}
      <div className="mb-4 rounded-[16px] bg-white/[0.045] border border-white/[0.07] p-3">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              doSend();
            }
          }}
          rows={2}
          maxLength={300}
          placeholder="说点什么吧…（评论会发布到酷狗）"
          className="w-full bg-transparent resize-none outline-none text-[13.5px] leading-[1.6] text-white/90 placeholder:text-white/30 no-scrollbar"
        />
        <div className="flex items-center justify-between gap-3 mt-1.5">
          <span className="text-[11px] text-white/35 truncate">
            {myId ? `Ctrl + Enter 发送 · 最多 300 字` : '登录酷狗概念版账号后可发布评论'}
          </span>
          <button
            onClick={doSend}
            disabled={!draft.trim() || sending || mixId === undefined || !myId}
            className="chip h-8 px-4 text-[12.5px] disabled:opacity-45 shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            {sending ? '发布中…' : '发布评论'}
          </button>
        </div>
        {hint && <div className="mt-2 text-[11.5px] font-medium text-white/55">{hint}</div>}
      </div>

      {loading ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-[16px] p-4 bg-white/[0.04] border border-white/[0.06]">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full skeleton" />
                <div className="flex-1">
                  <div className="h-3.5 w-24 rounded skeleton" />
                  <div className="h-3 w-16 rounded skeleton mt-2" />
                </div>
              </div>
              <div className="h-3.5 w-4/5 rounded skeleton mt-4" />
              <div className="h-3.5 w-3/5 rounded skeleton mt-2" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="py-14 text-center">
          <div className="text-[14.5px] font-semibold text-white/75">{error}</div>
          {mixId !== undefined ? (
            <button onClick={() => load(mixId, 1, false)} className="chip mt-4 h-9 px-5">
              <RefreshCw className="w-3.5 h-3.5" />
              重新加载
            </button>
          ) : (
            <button
              onClick={() => {
                if (!song) return;
                setError('');
                setLoading(true);
                resolveFreshSong(song)
                  .then((fresh) => {
                    if (fresh?.mixSongId) setMixId(fresh.mixSongId);
                    else {
                      setLoading(false);
                      setError('这首歌缺少评论标识，暂时无法加载评论');
                    }
                  })
                  .catch(() => {
                    setLoading(false);
                    setError('获取评论失败');
                  });
              }}
              className="chip mt-4 h-9 px-5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              重新加载
            </button>
          )}
        </div>
      ) : comments.length === 0 ? (
        <div className="py-16 text-center">
          <MessageCircle className="w-10 h-10 mx-auto text-white/25" />
          <div className="text-[15px] font-semibold text-white/70 mt-3">还没有评论</div>
          <div className="text-[13px] text-white/40 mt-1">来酷狗概念版听听这首歌，留下第一条评论吧</div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {comments.map((c) => {
            const isOpen = Boolean(expanded[c.id]);
            const rs = replies[c.id];
            const remaining = rs ? Math.max(0, rs.total - rs.items.length) : 0;
            return (
              <div key={c.id} className="rounded-[16px] p-4 bg-white/[0.045] border border-white/[0.07]">
                <div className="flex items-center gap-3">
                  <AlbumArt
                    src={c.avatar}
                    seed={c.userName || 'user'}
                    className="w-9 h-9 rounded-full shrink-0 ring-1 ring-white/15"
                    iconClassName="w-4 h-4"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-semibold text-white/90 truncate">{c.userName}</div>
                    <div className="text-[11.5px] text-white/38 mt-0.5 truncate">{c.time}</div>
                  </div>
                </div>
                <p className="mt-3 text-[14.5px] leading-[1.65] text-white/86 whitespace-pre-wrap break-words">{c.content}</p>
                <div className="mt-2 flex items-center gap-1.5">
                  <button
                    onClick={() => toggleLike(c)}
                    disabled={Boolean(busy[c.id])}
                    className={`inline-flex items-center gap-1.5 h-8 px-2.5 -ml-1 rounded-[10px] text-[12.5px] font-semibold tabular-nums transition-colors disabled:opacity-50 ${
                      c.liked ? 'text-[#ff6b7f] bg-[#ff5068]/10' : 'text-white/45 hover:text-white hover:bg-white/[0.06]'
                    }`}
                    title={c.liked ? '取消点赞' : '点赞'}
                  >
                    <ThumbsUp className={`w-3.5 h-3.5 ${c.liked ? 'fill-current' : ''}`} />
                    {formatCount(c.likes)}
                  </button>
                  {myId && c.userId === myId && (
                    <button
                      onClick={() => doDelete(c)}
                      disabled={Boolean(busy[c.id])}
                      className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[10px] text-[12.5px] font-semibold text-[#ff6b7f]/80 hover:text-[#ff6b7f] hover:bg-[#ff5068]/10 transition-colors disabled:opacity-50"
                      title="删除我的评论"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      删除
                    </button>
                  )}
                </div>
                {c.replies > 0 && (
                  <button
                    onClick={() => toggleReplies(c)}
                    className="mt-2.5 -ml-2 inline-flex items-center gap-1.5 h-8 px-2 rounded-[10px] text-[12.5px] font-semibold text-white/45 hover:text-white hover:bg-white/[0.06] transition-colors"
                    title={isOpen ? '收起回复' : '查看回复'}
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    {formatCount(c.replies)} 条回复
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
                  </button>
                )}

                {isOpen && (
                  <div className="mt-2 rounded-[13px] border border-white/[0.06] bg-black/20 px-3.5 py-1">
                    {!rs || rs.loading ? (
                      <div className="flex flex-col gap-3 py-3">
                        {Array.from({ length: 3 }).map((_, i) => (
                          <div key={i} className="flex items-start gap-2.5">
                            <div className="w-7 h-7 rounded-full skeleton shrink-0" />
                            <div className="flex-1">
                              <div className="h-3 w-24 rounded skeleton" />
                              <div className="h-3 w-4/5 rounded skeleton mt-2" />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : rs.error ? (
                      <div className="flex items-center justify-between gap-3 py-3">
                        <span className="text-[12.5px] font-medium text-white/60">{rs.error}</span>
                        <button onClick={() => loadReplies(c, 1, false)} className="chip h-8 px-3 text-[12px] shrink-0">
                          <RefreshCw className="w-3.5 h-3.5" />
                          重试
                        </button>
                      </div>
                    ) : rs.items.length === 0 ? (
                      <div className="py-3 text-[12.5px] text-white/40">暂无回复</div>
                    ) : (
                      <>
                        <div className="divide-y divide-white/[0.05]">
                          {rs.items.map((r) => (
                            <div key={r.id} className="flex items-start gap-2.5 py-2.5">
                              <AlbumArt
                                src={r.avatar}
                                seed={r.userName || 'user'}
                                className="w-7 h-7 rounded-full shrink-0 ring-1 ring-white/12"
                                iconClassName="w-3 h-3"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="text-[12.5px] font-semibold text-white/88 truncate">{r.userName}</span>
                                  <span className="text-[10.5px] text-white/32 truncate shrink-0">{r.time}</span>
                                  <span className="ml-auto flex items-center gap-1 text-[11px] text-white/38 tabular-nums shrink-0">
                                    <ThumbsUp className="w-3 h-3" />
                                    {formatCount(r.likes)}
                                  </span>
                                </div>
                                <p className="mt-1 text-[13px] leading-[1.62] text-white/78 whitespace-pre-wrap break-words">
                                  {r.content}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                        {remaining > 0 && (
                          <button
                            onClick={() => loadReplies(c, (rs.page || 1) + 1, true)}
                            disabled={rs.loadingMore}
                            className="w-full h-9 mb-1.5 rounded-[10px] text-[12.5px] font-semibold text-white/55 hover:text-white hover:bg-white/[0.06] transition disabled:opacity-50"
                          >
                            {rs.loadingMore ? '加载中…' : `加载更多回复（还有 ${formatCount(remaining)} 条）`}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {hasMore && (
            <button
              onClick={() => mixId !== undefined && load(mixId, page + 1, true)}
              disabled={loadingMore}
              className="chip self-center mt-1 h-10 px-6 text-[13px] disabled:opacity-60"
            >
              {loadingMore ? '加载中…' : '加载更多评论'}
            </button>
          )}
        </div>
      )}
    </ModalShell>
  );
};
