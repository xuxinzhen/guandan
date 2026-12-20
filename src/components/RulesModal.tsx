import React from 'react';
import { X } from 'lucide-react';

interface RulesModalProps {
  open: boolean;
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-xl bg-[#131d19] border border-amber-400/25 shadow-2xl text-[#f3efe6]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 flex items-center justify-between px-6 py-4 bg-[#131d19]/95 border-b border-white/10">
          <h2 className="text-lg font-display font-bold text-amber-200">掼蛋核心规则速查</h2>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-stone-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="关闭规则说明"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 text-sm leading-relaxed text-stone-200">
          <section>
            <h3 className="text-base font-semibold text-amber-300 mb-2">一、基本牌局与搭档</h3>
            <p>
              使用两副完整扑克牌共 <span className="font-mono-num font-semibold text-white">108</span> 张，四人每人
              <span className="font-mono-num font-semibold text-white"> 27 </span>张。面对面的两位玩家为固定队友：
              <span className="text-red-400 font-medium"> 南与北为红队</span>，
              <span className="text-sky-400 font-medium"> 东与西为蓝队</span>。未坐满时可随时开局，空位由可调智能级别的机器人自动补位。
            </p>
          </section>

          <section>
            <h3 className="text-base font-semibold text-amber-300 mb-2">二、单牌大小与「逢人配」</h3>
            <p className="mb-2">
              牌点从大到小为：<span className="font-mono-num text-white">大王 &gt; 小王 &gt; 当前级牌 &gt; A &gt; K &gt; Q &gt; J &gt; 10 &gt; ... &gt; 2</span>。
            </p>
            <p>
              当前级牌的两张<span className="text-amber-300 font-medium"> 红桃级牌</span>（牌面右上角带金色「配」印）为
              <strong className="text-white"> 逢人配（百搭牌）</strong>，可任意充当除大小王以外的任意牌，组成对子、三带二、顺子、木板、钢板、炸弹或同花顺。
            </p>
          </section>

          <section>
            <h3 className="text-base font-semibold text-amber-300 mb-2">三、合法牌型与炸弹等级</h3>
            <div className="grid sm:grid-cols-2 gap-3 text-xs sm:text-sm">
              <div className="p-3 rounded-lg bg-white/5 border border-white/10">
                <div className="font-semibold text-white mb-1">普通牌型</div>
                <ul className="space-y-1 text-stone-300">
                  <li>单张、对子、三张、三带二（比三张大小）</li>
                  <li>顺子：恰好 5 张连续单牌（A2345 最小，10JQKA 最大）</li>
                  <li>三连对（木板）：3 个连续对子（如 445566）</li>
                  <li>钢板（三同连张）：2 个连续三张（如 777888）</li>
                </ul>
              </div>
              <div className="p-3 rounded-lg bg-white/5 border border-white/10">
                <div className="font-semibold text-amber-300 mb-1">炸弹大小顺序（由小到大）</div>
                <p className="text-stone-200 leading-6 font-mono-num">
                  4张炸弹 &lt; 5张炸弹 &lt; <span className="text-amber-300 font-semibold">同花顺</span> &lt; 6张炸弹 &lt; 7张炸弹 &lt; 8张以上炸弹 &lt; <span className="text-red-400 font-semibold">天王炸（四王）</span>
                </p>
              </div>
            </div>
          </section>

          <section>
            <h3 className="text-base font-semibold text-amber-300 mb-2">四、接风、升级与进贡</h3>
            <ul className="space-y-1.5 text-stone-300 list-disc pl-5">
              <li>
                <strong className="text-white">接风</strong>：玩家出完最后手牌后，若其余三家均不出，由其对家队友获得自由出牌权。
              </li>
              <li>
                <strong className="text-white">升级</strong>：头游与二游同队（双下）升 3 级；头游与三游同队（单下）升 2 级；头游与末游同队升 1 级。打过 A 级（且队友非末游）即赢下整场。
              </li>
              <li>
                <strong className="text-white">进贡 / 还贡 / 抗贡</strong>：双下时末游、三游向头游、二游各进贡最大非配牌；单下时末游向头游进贡。收贡方还一张 ≤10 的牌。若输方共持有两张大王，则直接抗贡，由头游先出。
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
};
