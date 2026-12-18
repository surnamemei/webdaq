# WebDAQ · Reliability at the Limits

[Live lab](https://surnamemei.github.io/webdaq/?lang=en) · [中文实验室](https://surnamemei.github.io/webdaq/) · [BIN diagnostics](https://surnamemei.github.io/webdaq/?lang=en#bin) · [Serial monitor](https://surnamemei.github.io/webdaq/?lang=en#serial) · [Offline HTML](https://github.com/surnamemei/webdaq/releases/latest/download/WebDAQ.html)

**How much can you trust a captured signal?** Drop 1% of the frames, add 50 Hz interference or push the ADC into clipping. Compare the waveform, spectral density, coverage and error against the clean baseline.

For a quick demo, open the serial monitor, click **Start simulated stream**, wait two seconds and choose **Diagnose snapshot**. The simulator and physical ports use the same parser. Files and serial bytes stay in the browser. Hardware testing is pending.

Part of [Reliability at the Limits](https://surnamemei.github.io/groundinglab/series/), alongside Signal Detective and GroundingLab.

采集链路可靠性实验室 v0.3。支持虚拟回放、本地 BIN 诊断与只读 Web Serial。仅在选择硬件串口时请求端口权限。模拟流与硬件流共用接收器，尚未完成实板验证。

## v0.3 · 实时串口

- 无板体验：在「实时串口」启动模拟串口，等待约两秒，选择「诊断快照」。切回实时串口可停止并下载原始 BIN。模拟器每 40 ms 生成 10 个帧位，目标 250 帧位/秒，每 100 个帧位移除一帧、每 200 个帧位破坏另一帧的载荷。调度受浏览器影响。
- 实板：通过 localhost 或 HTTPS 在支持 [Web Serial](https://developer.chrome.com/docs/capabilities/serial) 的桌面浏览器打开。先确认设备已持续发送 NEXA v1 数据帧，设置与发送端一致的波特率，再点击「选择串口」。页面不发送启动、停止或配置命令。默认 115200，普通 8N1 UART 每字节占 10 位，128 字节 × 250 帧/秒至少需要 320000 baud，需两端均支持相应速率。USB 虚拟串口可能忽略该参数。
- 切换站内视图继续接收。停止操作取消读取、释放读取锁并关闭端口。读取中断后手动重连原端口，设备重新枚举后可重新选择。首次收到新会话字节时替换旧会话，计数和半帧缓存独立。关闭页面会丢失内存数据。
- 接收速率与有效帧率按至少一秒的实际时间间隔更新。总计覆盖整个会话。波形仅显示最近 250 个有效帧。缺口按相邻有效序号的 uint32 模差计算，步长 0 或大于 65,536 单独计数。CRC 候选失败可能已反映在缺口内。
- 1 MiB 环形缓冲保留原始字节，满后自动覆盖最旧部分。快照最多相当于 8,192 个 128 字节帧，首尾可能截断。BIN 诊断从快照字节 0 重新同步，统计范围与实时会话不同。需要保存数据时请及时下载，快照不提供连续落盘。
- npm run endurance 在 Chrome 运行约 36 秒，覆盖环形缓冲后下载 BIN、检查长度与序号缺口。该测试只使用模拟源。

## 30 秒实验

1. 选择「基线」，看 CH01 的 8 Hz 和 19 Hz 分量。勾选理想参考可显示无故障输入。
2. 切换「丢包 1%」。十帧消失，比较频谱底部和橙色缺口。加 0.5% CRC 错包，另外五帧到达后被拒绝。
3. 选择「工频干扰」，开关 50 Hz 陷波，比较右下角读数。
4. 选择「混合故障」，将额外增益降至 1×，看紫色触顶点消失。暂停后用方向键移动时间窗口。

## 运行

使用 Node 24 或 26 和 npm。进入项目目录后运行以下命令。

    npm ci
    npm run dev

    npm test
    npm run build
    npm run smoke

构建自动生成 dist/WebDAQ.html，可双击离线使用。smoke 需要本机 Chrome，直接打开离线文件验证中英文布局、键盘、播放和两种导出。

## 数据路径与口径

- 250 SPS，4 秒共 1,000 个帧位，时域窗长 1 秒。合成信号采用 NEXA HostCore 兼容模拟器常规输入的双正弦公式，零偏置，4.5 V 参考，基础增益 24。通道编号从零计算时，频率为 8 + 1.5 × (ch mod 8) Hz 和 19 + 2 × (ch mod 4) Hz，幅度分别为 28 和 6 µV。未模拟其他传感器，IMU、aux、flags、脱落掩码均置零。
- 叠加工频后施加额外增益，再量化和限幅。额外增益是故障模拟参数。触顶率统计所有有效帧中等于任一 int24 极值的通道值比例。设备时间戳按标称时间乘 (1 + ppm / 10⁶) 后四舍五入至 µs。频率轴与原始信号的生成仍按标称时钟。
- NEXA v1 数据帧共 128 字节。AA 55 11、flags、三个小端 uint32（序号、微秒、掩码）、32 个大端 int24、六个小端 int16、一个小端 uint16 和小端 CRC-16/CCITT-FALSE。CRC 覆盖前 126 字节。reference.hex 由 NEXA HostCore Compat v1.11.1 的 Python 参考编码器用 tests.mjs 所列合成边界值生成。
- 固定种子 20261218 的排列两端分别指定丢包和错包。生成器跳过丢包帧，在错包帧的字节偏移 17 翻转最低位。其余字节按 371 字节分块送入流解析器。利用模拟端已知帧数和完整帧边界，丢包数等于应发减实收，CRC 拒绝数等于实收减解码成功。真实串口的插删字节、乱序和重连需要独立计数与验证。
- 频谱为全段单边 Hann 周期图，按有效窗权平方和与采样率归一化，显示下限 −80 dB，读数下限 −120 dB。缺口权重置零，频谱会有泄漏。50 Hz 二阶陷波 Q=20，遇缺口清空状态，可能产生瞬态。紫点表示原始 ADC 触顶事件。
- CSV 含每个标称帧位、时间、注入配置、状态、触顶掩码和滤波前折算至输入端的 32 路 µV。无效行不填设备时间和采样值。BIN 保留实收字节，包括错包，无额外文件头。建议成对保存，BIN 本身不含模拟增益设置。

## 待实板验证

用板端发送日志交叉核对帧数、序号、时间戳和 CRC。测试实际拔插后重连、驱动兼容性和长时吞吐。WebUSB 与板端控制命令尚未实现。

## v0.2 · 同通道对比

选择频谱通道，同步比较无故障基线、注入后与陷波后三组数据。基线含 ADC 量化。覆盖率按有效帧计，RMSE 分别使用每组可用样本与对应理想值计算，缺口不补零。50 Hz 列沿用上图的 dB re 1 µV²/Hz 单频点读数。陷波降低工频不代表找回缺失样本。

## v0.2 · BIN 链路诊断

切换到「BIN 链路诊断」并选择「分析当前回放快照」，或导入本地 NEXA v1 裸帧文件。上限 16 MiB，解析在浏览器内完成，超过 150,000 个失败的同步候选时停止。有效帧按文件顺序绘制，每窗最多 250 帧。界面不推断采样率或额外增益。快照不会随新参数自动变化。

- 逐字节搜索 AA 55 11，校验失败后滑动一字节继续。CRC 失败是候选计数，可能包含误同步。未验证字节数等于文件长度减去通过校验的帧字节数。尾部字节指最后一个有效帧结束后的全部字节，可包含完整坏帧。
- 对相邻有效帧做 uint32 模差。序号步长 0 记相邻重复，2 至 65,536 记缺口，超过此范围记逆序或跳变。时间戳差为零或达到半个计数周期时记异常。该方法允许正常回绕。重排、重启和错帧都可能产生缺口，无法由此推断真实丢包数或文件两端损失。
- 事件可筛选，点击后紫线指向该帧或其后第一个有效帧，文件尾部指向末帧。列表最多显示每种筛选下前 100 条。CSV 保存全部事件，偏移从 0 开始，gap 和 rail 分别记录缺口长度和触顶通道数，tail 记录字节数，其他事件每行计 1。
- 默认混合故障回放导出后重新导入应得到 985 有效帧、15 个缺失序号、5 个 CRC 失败候选。后两者有重叠。上述结果来自合成数据。
