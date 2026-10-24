package yeow.neoforge.v26;

import net.minecraft.ChatFormatting;
import net.minecraft.world.scores.PlayerTeam;

import java.util.Locale;

/**
 * 26.1 的队伍颜色分叉：`PlayerTeam#setColor(ChatFormatting)` / `getColor()` 返回 ChatFormatting。
 * 26.2+ 改成 `Optional<TeamColor>`（见 26.2/26.3 版本目录的同名实现）。
 */
final class ScoreboardHooks {
    private ScoreboardHooks() {}

    static void setTeamColor(PlayerTeam team, String color) {
        team.setColor(ChatFormatting.valueOf(String.valueOf(color).toUpperCase(Locale.ROOT)));
    }

    static String teamColor(PlayerTeam team) {
        var c = team.getColor();
        return c != null ? c.name() : null;
    }
}
